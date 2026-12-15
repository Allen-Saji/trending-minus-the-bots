/**
 * Public addresses that identify the software behind a swap.
 * Fee wallets come from DefiLlama's dimension-adapters and Dune's spellbook;
 * program names from the solana-protocols registry and on-chain co-occurrence checks.
 * An address missing here lowers detail (the trade shows as a custom program). It never changes a trade's category.
 */

export type ToolKind = "app" | "aggregator" | "direct" | "custom" | "unknown";

/** Trading apps take their fee in SOL at these wallets. */
export const APP_FEE_WALLETS: Readonly<Record<string, string>> = {
  "7LCZckF6XXGQ1hDY6HFXBKWAtiUgL9QY5vj1C4Bn1Qjj": "Axiom",
  "4V65jvcDG9DSQioUVqVPiUcUY9v6sb6HKtMnsxSKEz5S": "Axiom",
  "CeA3sPZfWWToFEBmw5n1Y93tnV66Vmp8LacLzsVprgxZ": "Axiom",
  "AaG6of1gbj1pbDumvbSiTuJhRCRkkUNaWVxijSbWvTJW": "Axiom",
  "7oi1L8U9MRu5zDz5syFahsiLUric47LzvJBQX6r827ws": "Axiom",
  "9kPrgLggBJ69tx1czYAbp7fezuUmL337BsqQTKETUEhP": "Axiom",
  "DKyUs1xXMDy8Z11zNsLnUg3dy9HZf6hYZidB6WodcaGy": "Axiom",
  "4FobGn5ZWYquoJkxMzh2VUAWvV36xMgxQ3M7uG1pGGhd": "Axiom",
  "76sxKrPtgoJHDJvxwFHqb3cAXWfRHFLe3VpKcLCAHSEf": "Axiom",
  "H2cDR3EkJjtTKDQKk8SJS48du9mhsdzQhy8xJx5UMqQK": "Axiom",
  "8m5GkL7nVy95G4YVUbs79z873oVKqg2afgKRmqxsiiRm": "Axiom",
  "4kuG6NsAFJNwqEkac8GFDMMheCGKUPEbaRVHHyFHSwWz": "Axiom",
  "8vFGAKdwpn4hk7kc1cBgfWZzpyW3MEMDATDzVZhddeQb": "Axiom",
  "86Vh4XGLW2b6nvWbRyDs4ScgMXbuvRCHT7WbUT3RFxKG": "Axiom",
  "DZfEurFKFtSbdWZsKSDTqpqsQgvXxmESpvRtXkAdgLwM": "Axiom",
  "5L2QKqDn5ukJSWGyqR4RPvFvwnBabKWqAqMzH4heaQNB": "Axiom",
  "DYVeNgXGLAhZdeLMMYnCw1nPnMxkBN7fJnNpHmizTrrF": "Axiom",
  "Hbj6XdxX6eV4nfbYTseysibp4zZJtVRRPn2J3BhGRuK9": "Axiom",
  "846ah7iBSu9ApuCyEhA5xpnjHHX7d4QJKetWLbwzmJZ8": "Axiom",
  "5BqYhuD4q1YD3DMAYkc1FeTu9vqQVYYdfBAmkZjamyZg": "Axiom",
  "AxiomRXZAq1Jgjj9pHmNqVP7Lhu67wLXZJZbaK87TTSk": "Axiom",
  "AxiomRYAid8ZDhS1bJUAzEaNSr69aTWB9ATfdDLfUbnc": "Axiom",
  "AxiomRM2kX8uUAw3R5ZqKvvgnkN8uwvTTZw5BvYNs5uY": "Axiom",
  "BB5dnY55FXS1e1NXqZDwCzgdYJdMCj3B92PU6Q5Fb6DT": "GMGN",
  "7sHXjs1j7sDJGVSMSPjD1b4v3FD6uRSvRWfhRdfv5BiA": "GMGN",
  "HeZVpHj9jLwTVtMMbzQRf6mLtFPkWNSg11o68qrbUBa3": "GMGN",
  "ByRRgnZenY6W2sddo1VJzX9o4sMU4gPDUkcmgrpGBxRy": "GMGN",
  "DXfkEGoo6WFsdL7x6gLZ7r6Hw2S6HrtrAQVPWYx2A1s9": "GMGN",
  "3t9EKmRiAUcQUYzTZpNojzeGP1KBAVEEbDNmy6wECQpK": "GMGN",
  "DymeoWc5WLNiQBaoLuxrxDnDRvLgGZ1QGsEoCAM7Jsrx": "GMGN",
  "dBhdrmwBkRa66XxBuAK4WZeZnsZ6bHeHCCLXa3a8bTJ": "GMGN",
  "6TxjC5wJzuuZgTtnTMipwwULEbMPx5JPW3QwWkdTGnrn": "GMGN",
  "AVUCZyuT35YSuj4RH7fwiyPu82Djn2Hfg7y2ND2XcnZH": "Photon",
  "9RYJ3qr5eU5xAooqVcbmdeusjcViL5Nkiq7Gske3tiKq": "BullX",
  "F4hJ3Ee3c5UuaorKAMfELBjYCjiiLH75haZTKqTywRP3": "BullX",
  "J5XGHmzrRmnYWbmw45DbYkdZAU2bwERFZ11qCDXPvFB5": "Padre",
  "DoAsxPQgiyAxyaJNvpAAUb2ups6rbJRdYrCPyWxwRxBb": "Padre",
  "R4rNJHaffSUotNmqSKNEfDcJE8A7zJUkaoM5Jkd7cYX": "FOMO",
  "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51": "FOMO",
  "FBYmU5XbRgX2DV2i2SpPPpHpXmf6mdZS98wQChmUyMba": "Telemetry",
  "9yMwSPk9mrXSN7yDHUuZurAh1sjbJsfpUqjZ7SvVtdco": "Trojan",
  "BBYXdwhqbCxVRVtnuMTTxh8biNisz3ZxsnHfr44jXytR": "Trojan",
  "92Med3qeK7duC5iiYsHX38H2f2twJfRsSx93oNrza2VH": "Trojan",
  "2jwHNxavSoMZMEDbT1eV9PcPt5dDcayCqM6MkgaPpmWQ": "Trojan",
  "65gDv7pZQCZELsNpNYSFEBtNFpWZAbxmRFB6BGMqFkHH": "Trojan",
  "BWgb8wR1FEGiu1jCDSKuHKf752W27b4iN6SvoNCiK4qp": "Trojan",
  "8jgg7moFJkHyTtAv9M6RBSPMp2oXeXhuiUMKW8YbYCWn": "Trojan",
  "7HeD6sLLqAnKVRuSfc1Ko3BSPMNKWgGTiWLKXJF31vKM": "Bloom",
  "3kxSQybWEeQZsMuNWMRJH4TxrhwoDwfv41TNMLRzFP5A": "MevX",
  "BS3CyJ9rRC4Tp8G7f86r6hGvuu3XdrVGNVpbNM9U5WRZ": "MevX",
  "4Lpvp1q69SHentfYcMBUrkgvppeEx6ovHCSYjg4UYXiq": "MevX",
  "4DGMLhJqTBAB9xs1FodvXrfbdo5YqPSfDRaK1KZFXd1V": "MevX",
  "G9PhF9C9H83mAjjkdJz4MDqkufiTPMJkx7TnKE1kFyCp": "PepeBoost",
  "F34kcgMgCF7mYWkwLN3WN7KrFprr2NbwxuLvXx4fbztj": "Sol Trading Bot",
  "K1LRSA1DSoKBtC5DkcvnermRQ62YxogWSCZZPWQrdG5": "Sol Trading Bot",
  "HEPL5rTb6n1Ax6jt9z2XMPFJcDe9bSWvWQpsK7AMcbZg": "Sol Trading Bot",
  "96aFQc9qyqpjMfqdUeurZVYRrrwPJG2uPV6pceu4B1yb": "Sol Trading Bot",
  "BTQyUXhxiLrFPD5JUANCwg4ViibmNY39McmWk4bVNxLA": "Sol Trading Bot",
  "4vfFG2xGZsjXQgA6ZCTzA1PgUGLppFHY9eGnh3ZVGUuz": "Sol Trading Bot",
  "A7XTexV13EPnhtH55qhT7qmFkgYCMAMnfXk89VWu9PCJ": "Sol Trading Bot",
  "GreGavLfh5sK1BeQ2WYvmk352wbyNNzQdCmqWCV8QSib": "Sol Trading Bot",
  "ZG98FUCjb8mJ824Gbs6RsgVmr1FhXb2oNiJHa2dwmPd": "BONKbot",
  "8r2hZoDfk5hDWJ1sDujAi2Qr45ZyZw5EQxAXiMZWLKh2": "Banana Gun",
  "Cj297UauzMX64FU9dKJZRUBWszJ7tEWpVheasq4CfATV": "Banana Gun",
  "HKMh8nV3ysSofRi23LsfVGLGQKB415QAEfZT96kCcVj4": "Banana Gun",
  "7tQiiBdKoScWQkB1RmVuML7DBGnR31cuKPEtMM7Vy5SA": "Banana Gun",
  "4BBNEVRgrxVKv9f7pMNE788XM1tt379X9vNjpDH2KCL7": "Banana Gun",
  "47hEzz83VFR23rLTEeVm9A7eFzjJwjvdupPPmX3cePqF": "Banana Gun",
  "EMbqD9Y9jLXEa3RbCR8AsEW1kVa3EiJgDLVgvKh4qNFP": "Banana Gun",
  "Lk693UiTzQC4vobasRS1QGcYA9D6RGYLjHp1bWreQtM": "Banana Gun",
  "FRMxAnZgkW58zbYcE7Bxqsg99VWpJh6sMP5xLzAWNabN": "Maestro",
  "MaestroUL88UBnZr3wfoN7hqmNWFi3ZYCGqZoJJHE36": "Maestro",
  "noVaE91mUL5jTb8e9Vf6dqJdNPzJpEQ3uAdnQ8h4nVz": "Nova",
  "97VmzkjX9w8gMFS2RnHTSjtMEDbifGXBq9pgosFdFnM": "TradeWiz",
};

/** Routers and app programs, matched on the first swap instruction of the transaction. */
export const SWAP_PROGRAMS: Readonly<Record<string, { name: string; kind: ToolKind }>> = {
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4": { name: "Jupiter", kind: "aggregator" },
  "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH": { name: "DFlow", kind: "aggregator" },
  "proVF4pMXVaYqmy4NjniPh4pqKNfMmsihgd4wdkCX3u": { name: "OKX DEX", kind: "aggregator" },
  "j1o2qRpjcyUwEvwtcfhEQefh773ZgjxcVRry7LDqg5X": { name: "Jupiter limit orders", kind: "aggregator" },
  "FLASHX8DrLbgeR8FcfNV1F5krxYcYMUdBkrP1EPBtxB9": { name: "Axiom", kind: "app" },
  "7F2k5rXvmthLXJWCzxoCFbcuHdJx3JL1FxHFKSVxs8QB": { name: "Cielo", kind: "app" },
  "6Vo3245eszAb5wuqEMw8mGdbfRUdKbHhDHP5LcaGuTAB": { name: "pump.fun app", kind: "app" },
  "MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e": { name: "pump.fun app", kind: "app" },
  "GMgnVFR8Jb39LoXsEVzb3DvBy3ywCmdmJquHUy1Lrkqb": { name: "GMGN", kind: "app" },
  "GMGNreQcJFufBiCTLDBgKhYEfEe9B454UjpDr5CaSLA1": { name: "GMGN", kind: "app" },
  "MaestroAAe9ge5HTc64VbBQZ6fP77pwvrhM8i1XWSAx": { name: "Maestro", kind: "app" },
  "b1oomGGqPKGD6errbyfbVMBuzSC8WtAAYo8MwNafWW1": { name: "Bloom", kind: "app" },
  "term9YPb9mzAsABaqN71A4xdbxHmpBNZavpBiQKZzN3": { name: "Padre", kind: "app" },
};

/** DEX programs. A call straight to one of these used no router. */
export const DEX_PROGRAMS: ReadonlySet<string> = new Set([
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB",
  "HpNfyc2Saw7RKkQd8nEL4khUcuPhQ7WwY1B2qjx8jxFq",
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  "SoLFiHG9TfgtdUXUjWAxi3LtvYuFyDLVhBWxdMZxyCe",
  "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN",
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  "pswapRwCM9XkqRitvwZwYnBMsytxrHs6hDAGQ2u8fQm",
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
]);

/** System, token, memo and compute-budget programs that accompany a swap. */
export const COMPANION_PROGRAMS: ReadonlySet<string> = new Set([
  "11111111111111111111111111111111",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "ComputeBudget111111111111111111111111111111",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

/** FOMO pays its users' network fees from this wallet. */
export const FOMO_GAS_SPONSOR = "AgmLJBMDCqWynYnQiPCuj9ewsNNsBJXyzoUhD9LJzN51";
