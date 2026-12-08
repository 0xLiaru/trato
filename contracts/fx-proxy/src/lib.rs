//! # FX proxy oracle
//!
//! Reflector's testnet FX oracle only quotes a few currencies (ARS, BRL, MXN, EUR...),
//! while its mainnet FX oracle also quotes TRY, CLP, COP and PEN. Following Reflector's
//! own advice to put a proxy oracle between a consumer and the price feed, this contract
//! exposes the SEP-40 read interface (`lastprice`, `decimals`, `base`, `assets`) and routes
//! each currency to one of two sources:
//!
//! * `Route::Reflector` - forwarded live to the Reflector oracle on this network.
//! * `Route::Mirror` - prices relayed from Reflector's mainnet FX oracle by a trusted
//!   relayer, keeping the original mainnet timestamp so consumers can still detect staleness.
//!
//! On mainnet Trato points straight at Reflector and this proxy is not needed.

#![no_std]

use soroban_sdk::{
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    panic_with_error, symbol_short, Address, Env, Symbol, Vec,
};

/// Precision of every price served (same as Reflector's FX feeds).
pub const DECIMALS: u32 = 14;
/// Relayed timestamps may run at most this far ahead of the ledger clock.
pub const MAX_CLOCK_SKEW: u64 = 120;

const INSTANCE_TTL_THRESHOLD: u32 = 30 * 17_280;
const INSTANCE_TTL_EXTEND: u32 = 120 * 17_280;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Route {
    Reflector,
    Mirror,
}

/// One relayed price, as read from Reflector's mainnet FX oracle.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MirrorPrice {
    pub symbol: Symbol,
    pub price: i128,
    pub timestamp: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    DecimalsMismatch = 1,
    NotMirrored = 2,
    InvalidPrice = 3,
    TimestampInFuture = 4,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Relayer,
    Reflector,
    Symbols,
    Route(Symbol),
    Mirror(Symbol),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceRelayed {
    #[topic]
    pub symbol: Symbol,
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
pub trait Reflector {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

#[contract]
pub struct FxProxy;

#[contractimpl]
impl FxProxy {
    pub fn __constructor(env: Env, admin: Address, relayer: Address, reflector: Address) {
        Self::check_decimals(&env, &reflector);
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::Relayer, &relayer);
        s.set(&DataKey::Reflector, &reflector);
        s.set(&DataKey::Symbols, &Vec::<Symbol>::new(&env));
    }

    // ------------------------------------------------------------ admin

    /// Routes `symbol` to a source, or removes it when `route` is `None`.
    pub fn set_route(env: Env, symbol: Symbol, route: Option<Route>) {
        Self::admin(&env).require_auth();
        let s = env.storage().instance();
        let mut symbols: Vec<Symbol> = s.get(&DataKey::Symbols).unwrap();
        let pos = symbols.first_index_of(&symbol);
        match route {
            Some(r) => {
                s.set(&DataKey::Route(symbol.clone()), &r);
                if pos.is_none() {
                    symbols.push_back(symbol.clone());
                }
            }
            None => {
                s.remove(&DataKey::Route(symbol.clone()));
                if let Some(i) = pos {
                    symbols.remove(i);
                }
            }
        }
        if route != Some(Route::Mirror) {
            s.remove(&DataKey::Mirror(symbol));
        }
        s.set(&DataKey::Symbols, &symbols);
    }

    pub fn set_relayer(env: Env, relayer: Address) {
        Self::admin(&env).require_auth();
        env.storage().instance().set(&DataKey::Relayer, &relayer);
    }

    pub fn set_reflector(env: Env, reflector: Address) {
        Self::admin(&env).require_auth();
        Self::check_decimals(&env, &reflector);
        env.storage().instance().set(&DataKey::Reflector, &reflector);
    }

    // ------------------------------------------------------------ relayer

    /// Stores relayed mainnet prices. Prices not newer than the stored one are skipped,
    /// so the relayer can push blindly. Returns how many prices were updated.
    pub fn push_prices(env: Env, prices: Vec<MirrorPrice>) -> u32 {
        let relayer: Address = env.storage().instance().get(&DataKey::Relayer).unwrap();
        relayer.require_auth();

        let now = env.ledger().timestamp();
        let s = env.storage().instance();
        let mut updated = 0u32;
        for p in prices.iter() {
            let route: Option<Route> = s.get(&DataKey::Route(p.symbol.clone()));
            if route != Some(Route::Mirror) {
                panic_with_error!(&env, Error::NotMirrored);
            }
            if p.price <= 0 {
                panic_with_error!(&env, Error::InvalidPrice);
            }
            if p.timestamp > now + MAX_CLOCK_SKEW {
                panic_with_error!(&env, Error::TimestampInFuture);
            }
            let key = DataKey::Mirror(p.symbol.clone());
            let current: Option<PriceData> = s.get(&key);
            if let Some(c) = current {
                if p.timestamp <= c.timestamp {
                    continue;
                }
            }
            s.set(
                &key,
                &PriceData {
                    price: p.price,
                    timestamp: p.timestamp,
                },
            );
            PriceRelayed {
                symbol: p.symbol,
                price: p.price,
                timestamp: p.timestamp,
            }
            .publish(&env);
            updated += 1;
        }
        s.extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
        updated
    }

    // ------------------------------------------------------------ SEP-40 reads

    pub fn base(_env: Env) -> Asset {
        Asset::Other(symbol_short!("USD"))
    }

    pub fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    pub fn assets(env: Env) -> Vec<Asset> {
        let symbols: Vec<Symbol> = env.storage().instance().get(&DataKey::Symbols).unwrap();
        let mut out = Vec::new(&env);
        for s in symbols.iter() {
            out.push_back(Asset::Other(s));
        }
        out
    }

    pub fn route(env: Env, symbol: Symbol) -> Option<Route> {
        env.storage().instance().get(&DataKey::Route(symbol))
    }

    pub fn reflector(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Reflector).unwrap()
    }

    pub fn relayer(env: Env) -> Address {
        env.storage().instance().get(&DataKey::Relayer).unwrap()
    }

    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let symbol = match asset {
            Asset::Other(s) => s,
            Asset::Stellar(_) => return None,
        };
        let s = env.storage().instance();
        match s.get::<_, Route>(&DataKey::Route(symbol.clone())) {
            Some(Route::Reflector) => {
                let reflector: Address = s.get(&DataKey::Reflector).unwrap();
                ReflectorClient::new(&env, &reflector).lastprice(&Asset::Other(symbol))
            }
            Some(Route::Mirror) => s.get(&DataKey::Mirror(symbol)),
            None => None,
        }
    }
}

impl FxProxy {
    fn admin(env: &Env) -> Address {
        env.storage().instance().get(&DataKey::Admin).unwrap()
    }

    fn check_decimals(env: &Env, reflector: &Address) {
        if ReflectorClient::new(env, reflector).decimals() != DECIMALS {
            panic_with_error!(env, Error::DecimalsMismatch);
        }
    }
}

#[cfg(test)]
mod test;
