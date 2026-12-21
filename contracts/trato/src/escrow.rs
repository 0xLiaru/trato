//! Interface of the Trustless Work multi-release escrow, as published in the contract
//! spec of the deployed Wasm. Field names must match it exactly.

use soroban_sdk::{contractclient, contracttype, Address, Env, String, Vec};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Flags {
    pub approved: bool,
    pub disputed: bool,
    pub released: bool,
    pub resolved: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Roles {
    pub approver: Address,
    pub dispute_resolver: Address,
    pub platform: Address,
    pub release_signer: Address,
    pub service_provider: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EscrowMilestone {
    pub amount: i128,
    pub description: String,
    pub evidence: String,
    pub flags: Flags,
    pub receiver: Address,
    pub status: String,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Trustline {
    pub address: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Escrow {
    pub description: String,
    pub engagement_id: String,
    pub milestones: Vec<EscrowMilestone>,
    /// Platform fee in basis points (50 = 0.5%).
    pub platform_fee: u32,
    pub receiver_memo: u32,
    pub roles: Roles,
    pub title: String,
    pub trustline: Trustline,
}

#[allow(dead_code)]
#[contractclient(name = "EscrowClient")]
pub trait TrustlessWorkEscrow {
    fn get_escrow(env: Env) -> Escrow;
}
