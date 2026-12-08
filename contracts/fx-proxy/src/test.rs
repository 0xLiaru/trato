#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    contract, contractimpl, symbol_short,
    testutils::{Address as _, Ledger},
    vec, Address, Env,
};

#[contract]
pub struct MockReflector;

#[contractimpl]
impl MockReflector {
    pub fn set(env: Env, code: Symbol, price: i128, timestamp: u64) {
        env.storage()
            .instance()
            .set(&code, &PriceData { price, timestamp });
    }
    pub fn set_decimals(env: Env, d: u32) {
        env.storage().instance().set(&symbol_short!("dec"), &d);
    }
    pub fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&symbol_short!("dec"))
            .unwrap_or(14)
    }
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        match asset {
            Asset::Other(code) => env.storage().instance().get(&code),
            Asset::Stellar(_) => None,
        }
    }
}

const NOW: u64 = 1_796_750_100;

struct Setup<'a> {
    env: Env,
    proxy: FxProxyClient<'a>,
    reflector: MockReflectorClient<'a>,
    admin: Address,
    relayer: Address,
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(NOW);

    let reflector_id = env.register(MockReflector, ());
    let reflector = MockReflectorClient::new(&env, &reflector_id);
    reflector.set(&symbol_short!("BRL"), &17_581_475_128_644, &NOW);

    let admin = Address::generate(&env);
    let relayer = Address::generate(&env);
    let id = env.register(FxProxy, (admin.clone(), relayer.clone(), reflector_id));
    let proxy = FxProxyClient::new(&env, &id);
    proxy.set_route(&symbol_short!("BRL"), &Some(Route::Reflector));
    proxy.set_route(&symbol_short!("TRY"), &Some(Route::Mirror));

    Setup {
        env,
        proxy,
        reflector,
        admin,
        relayer,
    }
}

fn mp(env: &Env, sym: Symbol, price: i128, timestamp: u64) -> Vec<MirrorPrice> {
    vec![
        env,
        MirrorPrice {
            symbol: sym,
            price,
            timestamp,
        },
    ]
}

fn contract_err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

#[test]
fn reflector_route_forwards_live_price() {
    let s = setup();
    let p = s
        .proxy
        .lastprice(&Asset::Other(symbol_short!("BRL")))
        .unwrap();
    assert_eq!(p.price, 17_581_475_128_644);
    assert_eq!(p.timestamp, NOW);
}

#[test]
fn mirror_route_serves_relayed_price_with_original_timestamp() {
    let s = setup();
    assert_eq!(s.proxy.lastprice(&Asset::Other(symbol_short!("TRY"))), None);

    let n = s
        .proxy
        .push_prices(&mp(&s.env, symbol_short!("TRY"), 1_959_064_832_565, NOW - 240));
    assert_eq!(n, 1);
    assert_eq!(s.env.auths()[0].0, s.relayer);

    let p = s
        .proxy
        .lastprice(&Asset::Other(symbol_short!("TRY")))
        .unwrap();
    assert_eq!(p.price, 1_959_064_832_565);
    assert_eq!(p.timestamp, NOW - 240);
}

#[test]
fn older_or_equal_prices_are_skipped() {
    let s = setup();
    s.proxy
        .push_prices(&mp(&s.env, symbol_short!("TRY"), 100, NOW));
    assert_eq!(
        s.proxy
            .push_prices(&mp(&s.env, symbol_short!("TRY"), 200, NOW)),
        0
    );
    assert_eq!(
        s.proxy
            .push_prices(&mp(&s.env, symbol_short!("TRY"), 300, NOW - 300)),
        0
    );
    let p = s
        .proxy
        .lastprice(&Asset::Other(symbol_short!("TRY")))
        .unwrap();
    assert_eq!(p.price, 100);
}

#[test]
fn push_rejects_bad_input() {
    let s = setup();
    let e = s
        .proxy
        .try_push_prices(&mp(&s.env, symbol_short!("BRL"), 1, NOW))
        .unwrap_err()
        .unwrap();
    assert_eq!(e, contract_err(Error::NotMirrored));

    let e = s
        .proxy
        .try_push_prices(&mp(&s.env, symbol_short!("TRY"), 0, NOW))
        .unwrap_err()
        .unwrap();
    assert_eq!(e, contract_err(Error::InvalidPrice));

    let e = s
        .proxy
        .try_push_prices(&mp(&s.env, symbol_short!("TRY"), 1, NOW + 1_000))
        .unwrap_err()
        .unwrap();
    assert_eq!(e, contract_err(Error::TimestampInFuture));
}

#[test]
fn routes_and_assets() {
    let s = setup();
    assert_eq!(
        s.proxy.assets(),
        vec![
            &s.env,
            Asset::Other(symbol_short!("BRL")),
            Asset::Other(symbol_short!("TRY"))
        ]
    );
    assert_eq!(s.proxy.decimals(), 14);
    assert_eq!(s.proxy.base(), Asset::Other(symbol_short!("USD")));

    s.proxy.push_prices(&mp(&s.env, symbol_short!("TRY"), 5, NOW));
    s.proxy.set_route(&symbol_short!("TRY"), &None);
    assert_eq!(s.env.auths()[0].0, s.admin);
    assert_eq!(s.proxy.route(&symbol_short!("TRY")), None);
    assert_eq!(s.proxy.lastprice(&Asset::Other(symbol_short!("TRY"))), None);
    assert_eq!(
        s.proxy.assets(),
        vec![&s.env, Asset::Other(symbol_short!("BRL"))]
    );
    // unrouted symbol
    assert_eq!(s.proxy.lastprice(&Asset::Other(symbol_short!("CLP"))), None);
}

#[test]
fn rejects_reflector_with_other_decimals() {
    let s = setup();
    let other_id = s.env.register(MockReflector, ());
    MockReflectorClient::new(&s.env, &other_id).set_decimals(&7);
    let e = s
        .proxy
        .try_set_reflector(&other_id)
        .unwrap_err()
        .unwrap();
    assert_eq!(e, contract_err(Error::DecimalsMismatch));
    let _ = &s.reflector;
}
