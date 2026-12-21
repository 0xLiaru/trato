#![cfg(test)]
extern crate std;

use super::*;
use crate::escrow::{Escrow, EscrowMilestone, Flags, Roles, Trustline};
use crate::oracle::{Asset, PriceData};
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger},
    vec, Address, BytesN, Env, String, Symbol,
};

// ---------------------------------------------------------------- mock Reflector FX oracle

#[contract]
pub struct MockOracle;

#[contractimpl]
impl MockOracle {
    pub fn set_price(env: Env, code: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .instance()
            .set(&code, &PriceData { price, timestamp });
    }

    pub fn decimals(_env: Env) -> u32 {
        14
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        match asset {
            Asset::Other(code) => env.storage().instance().get(&code),
            Asset::Stellar(_) => None,
        }
    }
}

// ---------------------------------------------------------------- mock Trustless Work escrow

#[contract]
pub struct MockEscrow;

#[contractimpl]
impl MockEscrow {
    pub fn set_escrow(env: Env, escrow: Escrow) {
        env.storage()
            .instance()
            .set(&symbol_short!("escrow"), &escrow);
    }

    pub fn get_escrow(env: Env) -> Escrow {
        env.storage()
            .instance()
            .get(&symbol_short!("escrow"))
            .unwrap()
    }
}

// ---------------------------------------------------------------- fixtures

const NOW: u64 = 1_796_742_600;
// Real Reflector testnet values seen on 2026-12-08: 1 BRL = 0.17581475128644 USD.
const BRL_RATE: i128 = 17_581_475_128_644;
const ARS_RATE: i128 = 61_691_882_775; // 1 ARS = 0.00061691882775 USD

struct Setup<'a> {
    env: Env,
    client: TratoClient<'a>,
    oracle: MockOracleClient<'a>,
    admin: Address,
    seller: Address,
    buyer: Address,
    arbiter: Address,
    config: EscrowConfig,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);

    let oracle_id = env.register(MockOracle, ());
    let oracle = MockOracleClient::new(&env, &oracle_id);
    oracle.set_price(&symbol_short!("BRL"), &BRL_RATE, &NOW);
    oracle.set_price(&symbol_short!("ARS"), &ARS_RATE, &NOW);

    let admin = Address::generate(&env);
    let currencies = vec![&env, symbol_short!("BRL"), symbol_short!("ARS")];
    let config = EscrowConfig {
        wasm_hash: BytesN::from_array(&env, &[0u8; 32]),
        usdc: Address::generate(&env),
        platform: Address::generate(&env),
        max_platform_fee_bps: 50,
    };
    let id = env.register(
        Trato,
        (
            admin.clone(),
            oracle_id,
            900u64,
            currencies,
            config.clone(),
            1u64,
        ),
    );
    let client = TratoClient::new(&env, &id);

    Setup {
        seller: Address::generate(&env),
        buyer: Address::generate(&env),
        arbiter: Address::generate(&env),
        env,
        client,
        oracle,
        admin,
        config,
    }
}

/// Escrow terms that mirror the deal, as the app deploys them.
fn terms_for(s: &Setup, id: u64) -> Escrow {
    let d = s.client.get_deal(&id);
    let text = |t: &str| String::from_str(&s.env, t);
    let mut milestones = Vec::new(&s.env);
    for m in d.milestones.iter() {
        milestones.push_back(EscrowMilestone {
            amount: m.usdc_amount,
            description: m.title,
            evidence: text(""),
            flags: Flags {
                approved: false,
                disputed: false,
                released: false,
                resolved: false,
            },
            receiver: d.seller.clone(),
            status: text("pending"),
        });
    }
    Escrow {
        description: d.reference,
        engagement_id: text("trato-deal"),
        milestones,
        platform_fee: 50,
        receiver_memo: 0,
        roles: Roles {
            approver: d.buyer.clone(),
            dispute_resolver: d.arbiter,
            platform: s.config.platform.clone(),
            release_signer: d.buyer,
            service_provider: d.seller,
        },
        title: text("Trato deal"),
        trustline: Trustline {
            address: s.config.usdc.clone(),
        },
    }
}

/// Deploys an escrow and accepts its code (the test host gives every native contract
/// its own Wasm hash).
fn deploy_escrow<'a>(s: &Setup<'a>, terms: &Escrow) -> MockEscrowClient<'a> {
    let client = MockEscrowClient::new(&s.env, &s.env.register(MockEscrow, ()));
    client.set_escrow(terms);
    s.client.set_escrow_config(&config_for(s, &client.address));
    client
}

fn config_for(s: &Setup, escrow: &Address) -> EscrowConfig {
    let wasm_hash = match escrow.executable() {
        Some(Executable::Wasm(hash)) => hash,
        other => panic!("unexpected executable {other:?}"),
    };
    EscrowConfig {
        wasm_hash,
        ..s.config.clone()
    }
}

fn accepted_deal(s: &Setup) -> u64 {
    let id = create(s, symbol_short!("BRL"), 10_000_001);
    s.client.accept_deal(&id);
    id
}

fn edit_milestone(terms: &mut Escrow, i: u32, edit: impl Fn(&mut EscrowMilestone)) {
    let mut m = terms.milestones.get(i).unwrap();
    edit(&mut m);
    terms.milestones.set(i, m);
}

/// Linking an escrow whose terms were changed by `edit` fails with `expected`.
fn assert_link_refused(expected: Error, edit: impl Fn(&Setup, &mut Escrow)) {
    let s = setup();
    let id = accepted_deal(&s);
    let mut terms = terms_for(&s, id);
    edit(&s, &mut terms);
    let escrow = deploy_escrow(&s, &terms);
    let e = err(s.client.try_link_escrow(&id, &s.buyer, &escrow.address));
    assert_eq!(e, contract_err(expected));
    assert_eq!(s.client.get_deal(&id).status, DealStatus::Accepted);
}

fn two_milestones(env: &Env) -> Vec<MilestoneInput> {
    vec![
        env,
        MilestoneInput {
            title: String::from_str(env, "Shipment"),
            bps: 3_000,
        },
        MilestoneInput {
            title: String::from_str(env, "Delivery"),
            bps: 7_000,
        },
    ]
}

fn create(s: &Setup, currency: Symbol, amount: i128) -> u64 {
    s.client.create_deal(
        &s.seller,
        &s.buyer,
        &s.arbiter,
        &currency,
        &amount,
        &two_milestones(&s.env),
        &String::from_str(&s.env, "INV-001 / 2 containers of olive oil"),
        &3_600,
    )
}

fn err<T, E: core::fmt::Debug>(
    r: Result<Result<T, E>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
) -> soroban_sdk::Error {
    match r {
        Err(Ok(e)) => e,
        _ => panic!("expected a contract error"),
    }
}

fn contract_err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

// ---------------------------------------------------------------- quote math

#[test]
fn quote_converts_local_currency_to_usdc() {
    let s = setup();
    // 100,000.00 BRL * 0.17581475128644 = 17,581.475128644 USD -> 7 decimals, floored
    let q = s.client.quote(&symbol_short!("BRL"), &10_000_000);
    assert_eq!(q.usdc_amount, 175_814_751_286);
    assert_eq!(q.rate, BRL_RATE);
    assert_eq!(q.rate_decimals, 14);
    assert_eq!(q.rate_timestamp, NOW);

    // 2,500,000.00 ARS * 0.00061691882775 = 1,542.297069375 USD
    let q = s.client.quote(&symbol_short!("ARS"), &250_000_000);
    assert_eq!(q.usdc_amount, 15_422_970_693);
}

#[test]
fn quote_rejects_unsupported_currency() {
    let s = setup();
    let e = err(s.client.try_quote(&symbol_short!("TRY"), &100));
    assert_eq!(e, contract_err(Error::CurrencyNotSupported));
}

#[test]
fn quote_rejects_missing_price() {
    let s = setup();
    s.client.set_currency(&symbol_short!("MXN"), &true);
    let e = err(s.client.try_quote(&symbol_short!("MXN"), &100));
    assert_eq!(e, contract_err(Error::PriceUnavailable));
}

#[test]
fn quote_rejects_stale_price() {
    let s = setup();
    s.env.ledger().set_timestamp(NOW + 901);
    let e = err(s.client.try_quote(&symbol_short!("BRL"), &10_000));
    assert_eq!(e, contract_err(Error::PriceStale));
}

#[test]
fn quote_rejects_non_positive_amount() {
    let s = setup();
    let e = err(s.client.try_quote(&symbol_short!("BRL"), &0));
    assert_eq!(e, contract_err(Error::InvalidAmount));
}

// ---------------------------------------------------------------- create

#[test]
fn create_deal_locks_rate_and_splits_milestones() {
    let s = setup();
    let id = create(&s, symbol_short!("BRL"), 10_000_001); // odd amount to force rounding
    assert_eq!(id, 1);
    assert_eq!(s.client.deal_count(), 1);

    let d = s.client.get_deal(&id);
    assert_eq!(d.status, DealStatus::Proposed);
    assert_eq!(d.rate, BRL_RATE);
    assert_eq!(d.quote_expires_at, NOW + 3_600);
    assert_eq!(d.milestones.len(), 2);

    let m0 = d.milestones.get(0).unwrap();
    let m1 = d.milestones.get(1).unwrap();
    assert_eq!(m0.invoice_amount + m1.invoice_amount, d.invoice_amount);
    assert_eq!(m0.usdc_amount + m1.usdc_amount, d.usdc_amount);
    assert_eq!(m0.invoice_amount, 3_000_000); // 30% of 10,000,001 floored
    assert_eq!(m1.invoice_amount, 7_000_001);
}

#[test]
fn rate_stays_locked_when_oracle_moves() {
    let s = setup();
    let id = create(&s, symbol_short!("BRL"), 10_000_000);
    let before = s.client.get_deal(&id).usdc_amount;

    s.oracle
        .set_price(&symbol_short!("BRL"), &(BRL_RATE / 2), &(NOW + 300));
    s.env.ledger().set_timestamp(NOW + 300);
    s.client.accept_deal(&id);

    assert_eq!(s.client.get_deal(&id).usdc_amount, before);
}

#[test]
fn create_deal_validates_milestones() {
    let s = setup();
    let bad = vec![
        &s.env,
        MilestoneInput {
            title: String::from_str(&s.env, "Only half"),
            bps: 5_000,
        },
    ];
    let e = err(s.client.try_create_deal(
        &s.seller,
        &s.buyer,
        &s.arbiter,
        &symbol_short!("BRL"),
        &10_000,
        &bad,
        &String::from_str(&s.env, "x"),
        &3_600,
    ));
    assert_eq!(e, contract_err(Error::InvalidMilestones));

    let empty: Vec<MilestoneInput> = Vec::new(&s.env);
    let e = err(s.client.try_create_deal(
        &s.seller,
        &s.buyer,
        &s.arbiter,
        &symbol_short!("BRL"),
        &10_000,
        &empty,
        &String::from_str(&s.env, "x"),
        &3_600,
    ));
    assert_eq!(e, contract_err(Error::InvalidMilestones));
}

#[test]
fn create_deal_validates_parties_and_ttl() {
    let s = setup();
    let e = err(s.client.try_create_deal(
        &s.seller,
        &s.seller,
        &s.arbiter,
        &symbol_short!("BRL"),
        &10_000,
        &two_milestones(&s.env),
        &String::from_str(&s.env, "x"),
        &3_600,
    ));
    assert_eq!(e, contract_err(Error::InvalidParties));

    let e = err(s.client.try_create_deal(
        &s.seller,
        &s.buyer,
        &s.arbiter,
        &symbol_short!("BRL"),
        &10_000,
        &two_milestones(&s.env),
        &String::from_str(&s.env, "x"),
        &10,
    ));
    assert_eq!(e, contract_err(Error::InvalidQuoteTtl));
}

// ---------------------------------------------------------------- lifecycle

#[test]
fn full_deal_lifecycle() {
    let s = setup();
    let id = create(&s, symbol_short!("ARS"), 250_000_000);

    s.client.accept_deal(&id);
    assert_eq!(s.client.get_deal(&id).status, DealStatus::Accepted);

    let mut terms = terms_for(&s, id);
    let escrow = deploy_escrow(&s, &terms);
    s.client.link_escrow(&id, &s.buyer, &escrow.address);
    let d = s.client.get_deal(&id);
    assert_eq!(d.status, DealStatus::Active);
    assert_eq!(d.escrow, Some(escrow.address.clone()));

    let hash = BytesN::from_array(&s.env, &[7u8; 32]);
    s.client.submit_evidence(&id, &0, &hash);
    let m0 = s.client.get_deal(&id).milestones.get(0).unwrap();
    assert_eq!(m0.evidence, Some(hash));
    assert_eq!(m0.evidence_at, NOW);

    // one milestone released, the other split by the arbiter
    edit_milestone(&mut terms, 0, |m| m.flags.released = true);
    edit_milestone(&mut terms, 1, |m| m.flags.resolved = true);
    escrow.set_escrow(&terms);
    s.client.complete_deal(&id);
    assert_eq!(s.client.get_deal(&id).status, DealStatus::Completed);
}

#[test]
fn accept_fails_after_quote_expiry_and_requote_refreshes() {
    let s = setup();
    let id = create(&s, symbol_short!("BRL"), 10_000_000);

    // requote is refused while the quote is still valid
    let e = err(s.client.try_requote(&id));
    assert_eq!(e, contract_err(Error::QuoteStillValid));

    let later = NOW + 3_601;
    s.env.ledger().set_timestamp(later);
    let e = err(s.client.try_accept_deal(&id));
    assert_eq!(e, contract_err(Error::QuoteExpired));

    let new_rate = BRL_RATE + BRL_RATE / 10;
    s.oracle.set_price(&symbol_short!("BRL"), &new_rate, &later);
    let d = s.client.requote(&id);
    assert_eq!(d.rate, new_rate);
    assert_eq!(d.quote_expires_at, later + 3_600);

    s.client.accept_deal(&id);
    assert_eq!(s.client.get_deal(&id).status, DealStatus::Accepted);
}

#[test]
fn status_guards() {
    let s = setup();
    let id = create(&s, symbol_short!("BRL"), 10_000_000);
    let escrow = Address::generate(&s.env);

    // cannot link escrow or add evidence before acceptance
    let e = err(s.client.try_link_escrow(&id, &s.seller, &escrow));
    assert_eq!(e, contract_err(Error::InvalidStatus));
    let e = err(s
        .client
        .try_submit_evidence(&id, &0, &BytesN::from_array(&s.env, &[1u8; 32])));
    assert_eq!(e, contract_err(Error::InvalidStatus));

    // outsiders cannot link or cancel
    s.client.accept_deal(&id);
    let outsider = Address::generate(&s.env);
    let e = err(s.client.try_link_escrow(&id, &outsider, &escrow));
    assert_eq!(e, contract_err(Error::NotAParty));
    let e = err(s.client.try_cancel_deal(&id, &outsider));
    assert_eq!(e, contract_err(Error::NotAParty));

    // cannot cancel once the escrow is linked
    let escrow = deploy_escrow(&s, &terms_for(&s, id)).address;
    s.client.link_escrow(&id, &s.seller, &escrow);
    let e = err(s.client.try_cancel_deal(&id, &s.buyer));
    assert_eq!(e, contract_err(Error::InvalidStatus));

    // unknown milestone
    let e = err(s
        .client
        .try_submit_evidence(&id, &5, &BytesN::from_array(&s.env, &[1u8; 32])));
    assert_eq!(e, contract_err(Error::MilestoneNotFound));
}

#[test]
fn cancel_before_escrow() {
    let s = setup();
    let id = create(&s, symbol_short!("BRL"), 10_000_000);
    s.client.cancel_deal(&id, &s.buyer);
    assert_eq!(s.client.get_deal(&id).status, DealStatus::Cancelled);
    let e = err(s.client.try_accept_deal(&id));
    assert_eq!(e, contract_err(Error::InvalidStatus));
}

#[test]
fn unknown_deal() {
    let s = setup();
    let e = err(s.client.try_get_deal(&42));
    assert_eq!(e, contract_err(Error::DealNotFound));
}

// ---------------------------------------------------------------- escrow verification

#[test]
fn link_refuses_addresses_that_are_not_the_escrow_code() {
    let s = setup();
    let id = accepted_deal(&s);
    let asset = s
        .env
        .register_stellar_asset_contract_v2(Address::generate(&s.env))
        .address();
    for fake in [Address::generate(&s.env), asset] {
        let e = err(s.client.try_link_escrow(&id, &s.buyer, &fake));
        assert_eq!(e, contract_err(Error::EscrowNotGenuine));
    }

    // the right answers from unknown code are not enough
    let escrow = deploy_escrow(&s, &terms_for(&s, id)).address;
    s.client.set_escrow_config(&EscrowConfig {
        wasm_hash: BytesN::from_array(&s.env, &[9u8; 32]),
        ..s.config.clone()
    });
    assert_eq!(s.env.auths()[0].0, s.admin);
    let e = err(s.client.try_link_escrow(&id, &s.buyer, &escrow));
    assert_eq!(e, contract_err(Error::EscrowNotGenuine));

    s.client.set_escrow_config(&config_for(&s, &escrow));
    s.client.link_escrow(&id, &s.buyer, &escrow);
}

#[test]
fn link_refuses_other_parties() {
    let edits: [fn(&Setup, &mut Escrow); 5] = [
        |s, t| t.roles.approver = s.seller.clone(),
        |s, t| t.roles.release_signer = s.seller.clone(),
        |s, t| t.roles.service_provider = s.buyer.clone(),
        |s, t| t.roles.dispute_resolver = s.buyer.clone(),
        |s, t| edit_milestone(t, 1, |m| m.receiver = s.buyer.clone()),
    ];
    for edit in edits {
        assert_link_refused(Error::EscrowPartiesMismatch, edit);
    }
}

#[test]
fn link_refuses_another_asset() {
    assert_link_refused(Error::EscrowAssetMismatch, |s, t| {
        t.trustline.address = Address::generate(&s.env)
    });
}

#[test]
fn link_refuses_other_amounts() {
    let edits: [fn(&Setup, &mut Escrow); 4] = [
        |_, t| edit_milestone(t, 0, |m| m.amount -= 1),
        |_, t| edit_milestone(t, 1, |m| m.amount += 1),
        // same total, different split
        |_, t| {
            edit_milestone(t, 0, |m| m.amount -= 1);
            edit_milestone(t, 1, |m| m.amount += 1);
        },
        |_, t| {
            t.milestones.pop_back();
        },
    ];
    for edit in edits {
        assert_link_refused(Error::EscrowAmountsMismatch, edit);
    }
}

#[test]
fn link_refuses_another_platform_or_a_higher_fee() {
    assert_link_refused(Error::EscrowFeeMismatch, |s, t| {
        t.roles.platform = s.buyer.clone()
    });
    assert_link_refused(Error::EscrowFeeMismatch, |_, t| t.platform_fee = 51);
}

#[test]
fn an_escrow_backs_one_deal_only() {
    // already paid out
    assert_link_refused(Error::EscrowAlreadyUsed, |_, t| {
        edit_milestone(t, 0, |m| m.flags.released = true)
    });
    assert_link_refused(Error::EscrowAlreadyUsed, |_, t| {
        edit_milestone(t, 0, |m| m.flags.resolved = true)
    });

    // already linked to an identical deal
    let s = setup();
    let first = accepted_deal(&s);
    let second = accepted_deal(&s);
    let escrow = deploy_escrow(&s, &terms_for(&s, first)).address;
    s.client.link_escrow(&first, &s.buyer, &escrow);
    let e = err(s.client.try_link_escrow(&second, &s.buyer, &escrow));
    assert_eq!(e, contract_err(Error::EscrowAlreadyUsed));
}

#[test]
fn complete_requires_every_milestone_settled() {
    let s = setup();
    let id = accepted_deal(&s);
    let mut terms = terms_for(&s, id);
    let escrow = deploy_escrow(&s, &terms);
    s.client.link_escrow(&id, &s.buyer, &escrow.address);

    let refused = |expected: Error| {
        let e = err(s.client.try_complete_deal(&id));
        assert_eq!(e, contract_err(expected));
        assert_eq!(s.client.get_deal(&id).status, DealStatus::Active);
    };
    refused(Error::EscrowNotSettled);

    // approved or disputed is not paid
    edit_milestone(&mut terms, 0, |m| m.flags.released = true);
    edit_milestone(&mut terms, 1, |m| {
        m.flags.approved = true;
        m.flags.disputed = true;
    });
    escrow.set_escrow(&terms);
    refused(Error::EscrowNotSettled);

    // settled, but the platform lowered an amount after linking
    edit_milestone(&mut terms, 1, |m| {
        m.flags.released = true;
        m.amount -= 1;
    });
    escrow.set_escrow(&terms);
    refused(Error::EscrowAmountsMismatch);

    edit_milestone(&mut terms, 1, |m| m.amount += 1);
    escrow.set_escrow(&terms);
    s.client.complete_deal(&id);
    assert_eq!(s.client.get_deal(&id).status, DealStatus::Completed);
}

#[test]
fn ids_continue_from_an_earlier_contract() {
    let s = setup();
    let id = s.env.register(
        Trato,
        (
            s.admin.clone(),
            s.oracle.address.clone(),
            900u64,
            vec![&s.env, symbol_short!("BRL")],
            s.config.clone(),
            12u64,
        ),
    );
    let s = Setup {
        client: TratoClient::new(&s.env, &id),
        ..s
    };
    assert_eq!(s.client.deal_count(), 11);
    assert_eq!(create(&s, symbol_short!("BRL"), 10_000_000), 12);
    assert_eq!(s.client.deal_count(), 12);
}

// ---------------------------------------------------------------- auth

#[test]
fn create_requires_seller_auth_and_accept_requires_buyer_auth() {
    let s = setup();
    let id = create(&s, symbol_short!("BRL"), 10_000_000);
    assert_eq!(s.env.auths()[0].0, s.seller);

    s.client.accept_deal(&id);
    assert_eq!(s.env.auths()[0].0, s.buyer);
}

#[test]
fn admin_manages_currencies() {
    let s = setup();
    assert!(s.client.is_supported(&symbol_short!("BRL")));
    s.client.set_currency(&symbol_short!("BRL"), &false);
    assert_eq!(s.env.auths()[0].0, s.admin);
    assert!(!s.client.is_supported(&symbol_short!("BRL")));
}
