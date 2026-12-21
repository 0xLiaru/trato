//! # Trato deal contract
//!
//! A cross-border trade deal between a seller (exporter) and a buyer (importer):
//!
//! 1. The seller creates a deal invoiced in a local currency (e.g. 2,500,000.00 ARS).
//!    The contract reads the FX rate from a Reflector oracle and locks the USDC amount
//!    for every milestone (e.g. 30% on shipment, 70% on delivery).
//! 2. The buyer accepts the terms before the quote expires. If it expired, the seller
//!    can re-quote at the current rate.
//! 3. A Trustless Work multi-release escrow holding the USDC is linked to the deal.
//!    The contract checks that it is a genuine escrow whose parties, asset, amounts and
//!    fee match the deal. Funds move in the escrow; this contract keeps the agreed terms,
//!    the locked rate and tamper-proof evidence (document hashes) for each milestone.
//! 4. The buyer closes the deal once the escrow shows every milestone released or resolved.
//!
//! Amounts: invoice amounts use 2 decimals (minor units, e.g. cents/centavos);
//! USDC amounts use 7 decimals, as Stellar assets do. USDC is treated as 1:1 with USD.

#![no_std]

mod escrow;
mod oracle;

use escrow::{Escrow, EscrowClient};
use oracle::{Asset, ReflectorClient};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    BytesN, Env, Executable, String, Symbol, Vec,
};

/// Decimals of invoice amounts (minor units).
pub const INVOICE_DECIMALS: u32 = 2;
/// Decimals of Stellar asset amounts (USDC).
pub const USDC_DECIMALS: u32 = 7;
/// Basis points in 100%.
pub const BPS_TOTAL: u32 = 10_000;
/// Maximum milestones per deal (Trustless Work allows up to 50; trade deals need few).
pub const MAX_MILESTONES: u32 = 10;
/// Bounds for how long a locked quote stays valid for the buyer to accept.
pub const MIN_QUOTE_TTL: u64 = 5 * 60;
pub const MAX_QUOTE_TTL: u64 = 7 * 24 * 60 * 60;

const DAY_IN_LEDGERS: u32 = 17_280;
const DEAL_TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const DEAL_TTL_EXTEND: u32 = 120 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    CurrencyNotSupported = 1,
    PriceUnavailable = 2,
    PriceStale = 3,
    InvalidAmount = 4,
    InvalidMilestones = 5,
    InvalidParties = 6,
    InvalidQuoteTtl = 7,
    DealNotFound = 8,
    InvalidStatus = 9,
    QuoteExpired = 10,
    QuoteStillValid = 11,
    MilestoneNotFound = 12,
    NotAParty = 13,
    Overflow = 14,
    /// The address does not run the accepted Trustless Work escrow code.
    EscrowNotGenuine = 15,
    /// The escrow's buyer, seller or arbiter differ from the deal's.
    EscrowPartiesMismatch = 16,
    /// The escrow does not hold USDC.
    EscrowAssetMismatch = 17,
    /// The escrow's milestones or amounts differ from the locked terms.
    EscrowAmountsMismatch = 18,
    /// The escrow's platform account is not Trato's, or its fee is above the maximum.
    EscrowFeeMismatch = 19,
    /// The escrow is already linked to a deal, or already paid out.
    EscrowAlreadyUsed = 20,
    /// Some milestone is neither released nor resolved in the escrow.
    EscrowNotSettled = 21,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum DealStatus {
    /// Created by the seller with a locked quote, waiting for the buyer.
    Proposed,
    /// Buyer accepted the terms; waiting for the escrow to be linked.
    Accepted,
    /// Escrow linked; goods and milestones in progress.
    Active,
    /// All milestones settled; closed by the buyer.
    Completed,
    /// Cancelled before the escrow was linked.
    Cancelled,
}

/// Milestone terms as provided by the seller.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneInput {
    pub title: String,
    /// Share of the invoice in basis points (3000 = 30%).
    pub bps: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Milestone {
    pub title: String,
    pub bps: u32,
    /// Local-currency amount for this milestone (2 decimals).
    pub invoice_amount: i128,
    /// USDC amount for this milestone at the locked rate (7 decimals).
    pub usdc_amount: i128,
    /// SHA-256 hash of the latest evidence document (e.g. bill of lading).
    pub evidence: Option<BytesN<32>>,
    pub evidence_at: u64,
}

/// A rate read from the oracle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    pub currency: Symbol,
    pub invoice_amount: i128,
    /// USD value of 1 unit of `currency`, scaled by 10^rate_decimals.
    pub rate: i128,
    pub rate_decimals: u32,
    /// Oracle timestamp of the rate (unix seconds).
    pub rate_timestamp: u64,
    pub usdc_amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deal {
    pub id: u64,
    pub seller: Address,
    pub buyer: Address,
    pub arbiter: Address,
    /// Free text shown to both parties, e.g. invoice number and goods.
    pub reference: String,
    pub currency: Symbol,
    pub invoice_amount: i128,
    pub rate: i128,
    pub rate_decimals: u32,
    pub rate_timestamp: u64,
    pub usdc_amount: i128,
    pub quote_ttl: u64,
    pub quote_expires_at: u64,
    pub milestones: Vec<Milestone>,
    pub status: DealStatus,
    /// Trustless Work escrow contract holding the USDC.
    pub escrow: Option<Address>,
    pub created_at: u64,
    pub updated_at: u64,
}

/// What an escrow must look like to be linked to a deal.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowConfig {
    /// Hash of the Trustless Work multi-release escrow Wasm.
    pub wasm_hash: BytesN<32>,
    /// Stellar Asset Contract of USDC.
    pub usdc: Address,
    /// Trato's account: it collects the platform fee and, in Trustless Work, is the only
    /// one that can edit an escrow, so a deal party must never hold this role.
    pub platform: Address,
    pub max_platform_fee_bps: u32,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Oracle,
    MaxPriceAge,
    NextDealId,
    Currency(Symbol),
    Deal(u64),
    EscrowConfig,
    /// Deal id an escrow is linked to.
    EscrowDeal(Address),
}

// ---------------------------------------------------------------- events

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DealCreated {
    #[topic]
    pub deal_id: u64,
    pub seller: Address,
    pub buyer: Address,
    pub currency: Symbol,
    pub invoice_amount: i128,
    pub usdc_amount: i128,
    pub rate: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DealRequoted {
    #[topic]
    pub deal_id: u64,
    pub rate: i128,
    pub usdc_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DealAccepted {
    #[topic]
    pub deal_id: u64,
    pub buyer: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowLinked {
    #[topic]
    pub deal_id: u64,
    pub escrow: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EvidenceSubmitted {
    #[topic]
    pub deal_id: u64,
    pub milestone: u32,
    pub hash: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DealCompleted {
    #[topic]
    pub deal_id: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DealCancelled {
    #[topic]
    pub deal_id: u64,
    pub by: Address,
}

// ---------------------------------------------------------------- contract

#[contract]
pub struct Trato;

#[contractimpl]
impl Trato {
    /// `oracle`: Reflector FX oracle (base USD). `max_price_age`: seconds after which
    /// an oracle price is considered stale. `currencies`: invoice currencies enabled at deploy.
    /// `escrow`: what a linked escrow must look like. `first_deal_id`: 1, or the next free id
    /// when this contract takes over from an earlier one, so deal ids stay unique.
    pub fn __constructor(
        env: Env,
        admin: Address,
        oracle: Address,
        max_price_age: u64,
        currencies: Vec<Symbol>,
        escrow: EscrowConfig,
        first_deal_id: u64,
    ) {
        if first_deal_id == 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Oracle, &oracle);
        s.set(&DataKey::MaxPriceAge, &max_price_age);
        s.set(&DataKey::NextDealId, &first_deal_id);
        s.set(&DataKey::EscrowConfig, &escrow);
        for c in currencies.iter() {
            env.storage().persistent().set(&DataKey::Currency(c), &true);
        }
    }

    // ------------------------------------------------------------ admin

    pub fn set_currency(env: Env, currency: Symbol, enabled: bool) {
        Self::admin(&env).require_auth();
        let key = DataKey::Currency(currency);
        if enabled {
            env.storage().persistent().set(&key, &true);
        } else {
            env.storage().persistent().remove(&key);
        }
    }

    pub fn set_oracle(env: Env, oracle: Address, max_price_age: u64) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&DataKey::Oracle, &oracle);
        env.storage()
            .instance()
            .set(&DataKey::MaxPriceAge, &max_price_age);
    }

    /// Updates the accepted escrow code or terms, e.g. when Trustless Work ships a new
    /// version. Escrows that are already linked keep working.
    pub fn set_escrow_config(env: Env, config: EscrowConfig) {
        Self::admin(&env).require_auth();
        env.storage()
            .instance()
            .set(&DataKey::EscrowConfig, &config);
    }

    pub fn set_admin(env: Env, new_admin: Address) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&DataKey::Admin, &new_admin);
    }

    // ------------------------------------------------------------ views

    pub fn is_supported(env: Env, currency: Symbol) -> bool {
        env.storage().persistent().has(&DataKey::Currency(currency))
    }

    pub fn oracle(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Oracle).unwrap()
    }

    pub fn escrow_config(env: Env) -> EscrowConfig {
        Self::load_escrow_config(&env)
    }

    /// Price an invoice at the current oracle rate without creating a deal.
    pub fn quote(env: Env, currency: Symbol, invoice_amount: i128) -> Quote {
        Self::fetch_quote(&env, &currency, invoice_amount)
    }

    pub fn get_deal(env: Env, deal_id: u64) -> Deal {
        Self::load(&env, deal_id)
    }

    /// Id of the latest deal (ids run from `first_deal_id` to deal_count).
    pub fn deal_count(env: Env) -> u64 {
        let next: u64 = env.storage().instance().get(&DataKey::NextDealId).unwrap();
        next - 1
    }

    // ------------------------------------------------------------ deal flow

    /// Seller creates a deal; the USDC amounts are locked at the current oracle rate.
    #[allow(clippy::too_many_arguments)]
    pub fn create_deal(
        env: Env,
        seller: Address,
        buyer: Address,
        arbiter: Address,
        currency: Symbol,
        invoice_amount: i128,
        milestones: Vec<MilestoneInput>,
        reference: String,
        quote_ttl: u64,
    ) -> u64 {
        seller.require_auth();

        if seller == buyer || arbiter == seller || arbiter == buyer {
            panic_with_error!(&env, Error::InvalidParties);
        }
        if !(MIN_QUOTE_TTL..=MAX_QUOTE_TTL).contains(&quote_ttl) {
            panic_with_error!(&env, Error::InvalidQuoteTtl);
        }
        Self::validate_milestones(&env, &milestones);

        let q = Self::fetch_quote(&env, &currency, invoice_amount);
        let now = env.ledger().timestamp();

        let id: u64 = env.storage().instance().get(&DataKey::NextDealId).unwrap();
        env.storage()
            .instance()
            .set(&DataKey::NextDealId, &(id + 1));

        let mut terms = Vec::new(&env);
        for m in milestones.iter() {
            terms.push_back(Milestone {
                title: m.title,
                bps: m.bps,
                invoice_amount: 0,
                usdc_amount: 0,
                evidence: None,
                evidence_at: 0,
            });
        }

        let mut deal = Deal {
            id,
            seller: seller.clone(),
            buyer: buyer.clone(),
            arbiter,
            reference,
            currency: currency.clone(),
            invoice_amount,
            rate: 0,
            rate_decimals: 0,
            rate_timestamp: 0,
            usdc_amount: 0,
            quote_ttl,
            quote_expires_at: 0,
            milestones: terms,
            status: DealStatus::Proposed,
            escrow: None,
            created_at: now,
            updated_at: now,
        };
        Self::apply_quote(&env, &mut deal, &q);
        Self::save(&env, &deal);

        DealCreated {
            deal_id: id,
            seller,
            buyer,
            currency,
            invoice_amount,
            usdc_amount: deal.usdc_amount,
            rate: deal.rate,
        }
        .publish(&env);
        id
    }

    /// Seller refreshes an expired quote at the current oracle rate.
    pub fn requote(env: Env, deal_id: u64) -> Deal {
        let mut deal = Self::load(&env, deal_id);
        deal.seller.require_auth();
        Self::expect_status(&env, &deal, DealStatus::Proposed);
        if env.ledger().timestamp() <= deal.quote_expires_at {
            panic_with_error!(&env, Error::QuoteStillValid);
        }
        let q = Self::fetch_quote(&env, &deal.currency, deal.invoice_amount);
        Self::apply_quote(&env, &mut deal, &q);
        Self::save(&env, &deal);
        DealRequoted {
            deal_id,
            rate: deal.rate,
            usdc_amount: deal.usdc_amount,
        }
        .publish(&env);
        deal
    }

    /// Buyer accepts the terms and the locked rate.
    pub fn accept_deal(env: Env, deal_id: u64) -> Deal {
        let mut deal = Self::load(&env, deal_id);
        deal.buyer.require_auth();
        Self::expect_status(&env, &deal, DealStatus::Proposed);
        if env.ledger().timestamp() > deal.quote_expires_at {
            panic_with_error!(&env, Error::QuoteExpired);
        }
        deal.status = DealStatus::Accepted;
        Self::save(&env, &deal);
        DealAccepted {
            deal_id,
            buyer: deal.buyer.clone(),
        }
        .publish(&env);
        deal
    }

    /// Links the Trustless Work escrow that holds the deal's USDC. Either party may link it.
    /// Refused unless the address runs the accepted escrow code and its parties, asset,
    /// milestone amounts and fee match the deal.
    pub fn link_escrow(env: Env, deal_id: u64, caller: Address, escrow: Address) -> Deal {
        let mut deal = Self::load(&env, deal_id);
        Self::require_party(&env, &deal, &caller);
        Self::expect_status(&env, &deal, DealStatus::Accepted);
        Self::verify_new_escrow(&env, &deal, &escrow);
        let key = DataKey::EscrowDeal(escrow.clone());
        env.storage().persistent().set(&key, &deal_id);
        env.storage()
            .persistent()
            .extend_ttl(&key, DEAL_TTL_THRESHOLD, DEAL_TTL_EXTEND);
        deal.escrow = Some(escrow.clone());
        deal.status = DealStatus::Active;
        Self::save(&env, &deal);
        EscrowLinked { deal_id, escrow }.publish(&env);
        deal
    }

    /// Seller records the SHA-256 hash of a milestone document (bill of lading,
    /// delivery receipt...). Re-submitting replaces it; every version stays in the event log.
    pub fn submit_evidence(env: Env, deal_id: u64, milestone: u32, hash: BytesN<32>) -> Deal {
        let mut deal = Self::load(&env, deal_id);
        deal.seller.require_auth();
        Self::expect_status(&env, &deal, DealStatus::Active);
        let mut m = deal
            .milestones
            .get(milestone)
            .unwrap_or_else(|| panic_with_error!(&env, Error::MilestoneNotFound));
        m.evidence = Some(hash.clone());
        m.evidence_at = env.ledger().timestamp();
        deal.milestones.set(milestone, m);
        Self::save(&env, &deal);
        EvidenceSubmitted {
            deal_id,
            milestone,
            hash,
        }
        .publish(&env);
        deal
    }

    /// Buyer closes the deal. Refused until the escrow shows every milestone released or
    /// resolved, with the amounts still equal to the locked terms.
    pub fn complete_deal(env: Env, deal_id: u64) -> Deal {
        let mut deal = Self::load(&env, deal_id);
        deal.buyer.require_auth();
        Self::expect_status(&env, &deal, DealStatus::Active);
        let address = deal.escrow.clone().unwrap();
        let escrow = EscrowClient::new(&env, &address).get_escrow();
        Self::verify_escrow_terms(&env, &deal, &escrow);
        if !escrow
            .milestones
            .iter()
            .all(|m| m.flags.released || m.flags.resolved)
        {
            panic_with_error!(&env, Error::EscrowNotSettled);
        }
        deal.status = DealStatus::Completed;
        Self::save(&env, &deal);
        DealCompleted { deal_id }.publish(&env);
        deal
    }

    /// Either party cancels a deal before the escrow is linked.
    pub fn cancel_deal(env: Env, deal_id: u64, caller: Address) -> Deal {
        let mut deal = Self::load(&env, deal_id);
        Self::require_party(&env, &deal, &caller);
        if deal.status != DealStatus::Proposed && deal.status != DealStatus::Accepted {
            panic_with_error!(&env, Error::InvalidStatus);
        }
        deal.status = DealStatus::Cancelled;
        Self::save(&env, &deal);
        DealCancelled {
            deal_id,
            by: caller,
        }
        .publish(&env);
        deal
    }
}

// ---------------------------------------------------------------- internals

impl Trato {
    fn admin(env: &Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    fn load_escrow_config(env: &Env) -> EscrowConfig {
        env.storage()
            .instance()
            .get(&DataKey::EscrowConfig)
            .unwrap()
    }

    /// Checks an escrow before it is linked. The code hash comes first: the answers of
    /// `get_escrow` can only be trusted from known code.
    fn verify_new_escrow(env: &Env, deal: &Deal, address: &Address) {
        let config = Self::load_escrow_config(env);
        if address.executable() != Some(Executable::Wasm(config.wasm_hash)) {
            panic_with_error!(env, Error::EscrowNotGenuine);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::EscrowDeal(address.clone()))
        {
            panic_with_error!(env, Error::EscrowAlreadyUsed);
        }
        let escrow = EscrowClient::new(env, address).get_escrow();
        Self::verify_escrow_terms(env, deal, &escrow);
        if escrow.roles.platform != config.platform
            || escrow.platform_fee > config.max_platform_fee_bps
        {
            panic_with_error!(env, Error::EscrowFeeMismatch);
        }
        if escrow
            .milestones
            .iter()
            .any(|m| m.flags.released || m.flags.resolved)
        {
            panic_with_error!(env, Error::EscrowAlreadyUsed);
        }
    }

    /// Checks that the escrow pays the deal's seller the locked USDC amounts, on the
    /// buyer's approval, with the deal's arbiter for disputes.
    fn verify_escrow_terms(env: &Env, deal: &Deal, escrow: &Escrow) {
        let r = &escrow.roles;
        if r.approver != deal.buyer
            || r.release_signer != deal.buyer
            || r.service_provider != deal.seller
            || r.dispute_resolver != deal.arbiter
            || escrow.milestones.iter().any(|m| m.receiver != deal.seller)
        {
            panic_with_error!(env, Error::EscrowPartiesMismatch);
        }
        if escrow.trustline.address != Self::load_escrow_config(env).usdc {
            panic_with_error!(env, Error::EscrowAssetMismatch);
        }
        if escrow.milestones.len() != deal.milestones.len()
            || escrow
                .milestones
                .iter()
                .zip(deal.milestones.iter())
                .any(|(e, d)| e.amount != d.usdc_amount)
        {
            panic_with_error!(env, Error::EscrowAmountsMismatch);
        }
    }

    fn load(env: &Env, deal_id: u64) -> Deal {
        let key = DataKey::Deal(deal_id);
        let deal: Deal = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(env, Error::DealNotFound));
        env.storage()
            .persistent()
            .extend_ttl(&key, DEAL_TTL_THRESHOLD, DEAL_TTL_EXTEND);
        deal
    }

    fn save(env: &Env, deal: &Deal) {
        let mut deal = deal.clone();
        deal.updated_at = env.ledger().timestamp();
        let key = DataKey::Deal(deal.id);
        env.storage().persistent().set(&key, &deal);
        env.storage()
            .persistent()
            .extend_ttl(&key, DEAL_TTL_THRESHOLD, DEAL_TTL_EXTEND);
        env.storage()
            .instance()
            .extend_ttl(DEAL_TTL_THRESHOLD, DEAL_TTL_EXTEND);
    }

    fn expect_status(env: &Env, deal: &Deal, status: DealStatus) {
        if deal.status != status {
            panic_with_error!(env, Error::InvalidStatus);
        }
    }

    fn require_party(env: &Env, deal: &Deal, caller: &Address) {
        if *caller != deal.seller && *caller != deal.buyer {
            panic_with_error!(env, Error::NotAParty);
        }
        caller.require_auth();
    }

    fn validate_milestones(env: &Env, milestones: &Vec<MilestoneInput>) {
        let n = milestones.len();
        if n == 0 || n > MAX_MILESTONES {
            panic_with_error!(env, Error::InvalidMilestones);
        }
        let mut total: u32 = 0;
        for m in milestones.iter() {
            if m.bps == 0 || m.title.is_empty() {
                panic_with_error!(env, Error::InvalidMilestones);
            }
            total = total
                .checked_add(m.bps)
                .unwrap_or_else(|| panic_with_error!(env, Error::InvalidMilestones));
        }
        if total != BPS_TOTAL {
            panic_with_error!(env, Error::InvalidMilestones);
        }
    }

    /// Reads the oracle and converts `invoice_amount` (2 decimals) to USDC (7 decimals).
    fn fetch_quote(env: &Env, currency: &Symbol, invoice_amount: i128) -> Quote {
        if !env
            .storage()
            .persistent()
            .has(&DataKey::Currency(currency.clone()))
        {
            panic_with_error!(env, Error::CurrencyNotSupported);
        }
        if invoice_amount <= 0 {
            panic_with_error!(env, Error::InvalidAmount);
        }

        let oracle: Address = env.storage().instance().get(&DataKey::Oracle).unwrap();
        let max_age: u64 = env.storage().instance().get(&DataKey::MaxPriceAge).unwrap();
        let client = ReflectorClient::new(env, &oracle);

        let price = client
            .lastprice(&Asset::Other(currency.clone()))
            .unwrap_or_else(|| panic_with_error!(env, Error::PriceUnavailable));
        if price.price <= 0 {
            panic_with_error!(env, Error::PriceUnavailable);
        }
        let now = env.ledger().timestamp();
        if now.saturating_sub(price.timestamp) > max_age {
            panic_with_error!(env, Error::PriceStale);
        }
        let decimals = client.decimals();
        let usdc_amount = to_usdc(env, invoice_amount, price.price, decimals);
        if usdc_amount <= 0 {
            panic_with_error!(env, Error::InvalidAmount);
        }

        Quote {
            currency: currency.clone(),
            invoice_amount,
            rate: price.price,
            rate_decimals: decimals,
            rate_timestamp: price.timestamp,
            usdc_amount,
        }
    }

    /// Writes the quote into the deal and splits amounts across milestones.
    /// The last milestone takes the rounding remainder so the parts always add up.
    fn apply_quote(env: &Env, deal: &mut Deal, q: &Quote) {
        deal.rate = q.rate;
        deal.rate_decimals = q.rate_decimals;
        deal.rate_timestamp = q.rate_timestamp;
        deal.usdc_amount = q.usdc_amount;
        deal.quote_expires_at = env.ledger().timestamp() + deal.quote_ttl;

        let n = deal.milestones.len();
        let mut invoice_left = deal.invoice_amount;
        let mut usdc_left = deal.usdc_amount;
        for i in 0..n {
            let mut m = deal.milestones.get(i).unwrap();
            if i + 1 == n {
                m.invoice_amount = invoice_left;
                m.usdc_amount = usdc_left;
            } else {
                m.invoice_amount = share(env, deal.invoice_amount, m.bps);
                m.usdc_amount = share(env, deal.usdc_amount, m.bps);
                invoice_left -= m.invoice_amount;
                usdc_left -= m.usdc_amount;
            }
            if m.usdc_amount <= 0 {
                panic_with_error!(env, Error::InvalidAmount);
            }
            deal.milestones.set(i, m);
        }
    }
}

fn share(env: &Env, amount: i128, bps: u32) -> i128 {
    amount
        .checked_mul(bps as i128)
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow))
        / BPS_TOTAL as i128
}

/// usdc = invoice_minor * rate * 10^USDC_DECIMALS / (10^rate_decimals * 10^INVOICE_DECIMALS)
fn to_usdc(env: &Env, invoice_minor: i128, rate: i128, rate_decimals: u32) -> i128 {
    let num = invoice_minor
        .checked_mul(rate)
        .and_then(|v| v.checked_mul(10i128.pow(USDC_DECIMALS)))
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow));
    let den = 10i128
        .checked_pow(rate_decimals + INVOICE_DECIMALS)
        .unwrap_or_else(|| panic_with_error!(env, Error::Overflow));
    num / den
}

#[cfg(test)]
mod test;
