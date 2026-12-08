//! Minimal client for Reflector price oracles (SEP-40 interface).
//!
//! Trato uses Reflector's "Foreign Exchange Rates" feed, whose base asset is USD:
//! `lastprice(Other("BRL"))` returns the USD value of 1 BRL, scaled by `10^decimals()`.

use soroban_sdk::{contractclient, contracttype, Address, Env, Symbol, Vec};

/// Asset identifier used by Reflector. Fiat currencies are `Other(Symbol)`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

/// A price record: `price / 10^decimals` units of the base asset (USD), sampled at `timestamp`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[allow(dead_code)]
#[contractclient(name = "ReflectorClient")]
pub trait Reflector {
    fn base(env: Env) -> Asset;
    fn assets(env: Env) -> Vec<Asset>;
    fn decimals(env: Env) -> u32;
    fn resolution(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}
