// SolScope v1.4.2 — Offline partner contract fixtures for Browser Tab 4 (classic script, data only).
// GENERATED from fixtures/partner-contracts/solscan-v2-sample.json + birdeye-v3-sample.json — do not hand-edit;
// test/v14.test.js asserts this file is deep-equal to those JSON fixtures.
// Synthetic values in documented Solscan routers[] array & Birdeye shapes. NOT live API responses. No API keys exist in this file.
(function (root) {
  "use strict";
  root.SolScopePartnerFixtures = {
    solscan: {
      "_fixture": {
        "kind": "offline-contract-fixture",
        "partner": "Solscan Pro API v2.0",
        "capturedLive": false,
        "note": "Synthetic values arranged in the documented response shape. NOT a captured live mainnet response: addresses, signatures and amounts are illustrative placeholders used to replay SolScope normalization offline.",
        "docs": [
          "https://pro-api.solscan.io/pro-api-docs/v2.0/reference/v2-token-defi-activities",
          "https://pro-api.solscan.io/pro-api-docs/v2.0/reference/v2-account-metadata",
          "https://pro-api.solscan.io/pro-api-docs/v2.0/reference/v2-token-price-ohlcv"
        ]
      },
      "mint": "So1ScopePartnerFixture1111111111111111111111",
      "symbol": "FXTR",
      "endpoints": {
        "/v2.0/token/holders": {
          "success": true,
          "data": {
            "total": 7,
            "items": [
              {
                "address": "FixtureWa11etA111111111111111111111111111111",
                "amount": 94000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et1111111111111111111111111111111",
                "rank": 1
              },
              {
                "address": "FixtureWa11etB111111111111111111111111111111",
                "amount": 86000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et2111111111111111111111111111111",
                "rank": 2
              },
              {
                "address": "FixtureWa11etC111111111111111111111111111111",
                "amount": 78000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et3111111111111111111111111111111",
                "rank": 3
              },
              {
                "address": "FixtureWa11etD111111111111111111111111111111",
                "amount": 69000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et4111111111111111111111111111111",
                "rank": 4
              },
              {
                "address": "FixtureWa11etE111111111111111111111111111111",
                "amount": 57000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et5111111111111111111111111111111",
                "rank": 5
              },
              {
                "address": "FixtureWa11etF111111111111111111111111111111",
                "amount": 21000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et6111111111111111111111111111111",
                "rank": 6
              },
              {
                "address": "FixtureWa11etG111111111111111111111111111111",
                "amount": 18000000000000,
                "decimals": 6,
                "owner": "FixtureWa11et7111111111111111111111111111111",
                "rank": 7
              }
            ]
          }
        },
        "/v2.0/account/metadata/multi": {
          "success": true,
          "data": [
            {
              "account_address": "FixtureWa11et1111111111111111111111111111111",
              "account_label": null,
              "account_tags": [],
              "account_type": "address",
              "funded_by": {
                "funded_by": "FixtureFunder1111111111111111111111111111111",
                "tx_hash": "FixtureTxF111111111111111111111111111111111111111111111111111111111111111111111111111111",
                "block_time": 1798000000
              },
              "active_age": 3
            },
            {
              "account_address": "FixtureWa11et2111111111111111111111111111111",
              "account_label": null,
              "account_tags": [],
              "account_type": "address",
              "funded_by": {
                "funded_by": "FixtureFunder1111111111111111111111111111111",
                "tx_hash": "FixtureTxF211111111111111111111111111111111111111111111111111111111111111111111111111111",
                "block_time": 1798000004
              },
              "active_age": 3
            },
            {
              "account_address": "FixtureWa11et3111111111111111111111111111111",
              "account_label": null,
              "account_tags": [],
              "account_type": "address",
              "funded_by": {
                "funded_by": "FixtureFunder1111111111111111111111111111111",
                "tx_hash": "FixtureTxF311111111111111111111111111111111111111111111111111111111111111111111111111111",
                "block_time": 1798000009
              },
              "active_age": 3
            },
            {
              "account_address": "FixtureWa11et4111111111111111111111111111111",
              "account_label": null,
              "account_tags": [],
              "account_type": "address",
              "funded_by": {
                "funded_by": "FixtureFunder1111111111111111111111111111111",
                "tx_hash": "FixtureTxF411111111111111111111111111111111111111111111111111111111111111111111111111111",
                "block_time": 1798000011
              },
              "active_age": 3
            },
            {
              "account_address": "FixtureWa11et5111111111111111111111111111111",
              "account_label": null,
              "account_tags": [],
              "account_type": "address",
              "funded_by": {
                "funded_by": "FixtureFunder2111111111111111111111111111111",
                "tx_hash": "FixtureTxF511111111111111111111111111111111111111111111111111111111111111111111111111111",
                "block_time": 1798000500
              },
              "active_age": 3
            },
            {
              "account_address": "FixtureWa11et6111111111111111111111111111111",
              "account_label": "Binance Hot Wallet",
              "account_tags": [
                "exchange_wallet"
              ],
              "account_type": "address",
              "funded_by": {
                "funded_by": "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
                "tx_hash": "FixtureTxF611111111111111111111111111111111111111111111111111111111111111111111111111111",
                "block_time": 1790000000
              },
              "active_age": 96
            },
            {
              "account_address": "FixtureWa11et7111111111111111111111111111111",
              "account_label": null,
              "account_tags": [],
              "account_type": "address",
              "active_age": 41
            }
          ]
        },
        "/v2.0/token/defi/activities": {
          "success": true,
          "data": [
            {
              "block_id": 389412901,
              "trans_id": "FixtureTxA111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798052801,
              "time": "2026-12-23T18:26:41.000Z",
              "activity_type": "ACTIVITY_AGG_TOKEN_SWAP",
              "from_address": "FixtureWa11et1111111111111111111111111111111",
              "sources": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
                "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
              ],
              "platform": [
                "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4"
              ],
              "value": 375.5,
              "routers": [
                {
                  "token1": "So11111111111111111111111111111111111111112",
                  "token1_decimals": 9,
                  "amount1": 2500000000,
                  "amount1_str": "2500000000",
                  "token2": "So1ScopePartnerFixture1111111111111111111111",
                  "token2_decimals": 6,
                  "amount2": 312916666666,
                  "amount2_str": "312916666666",
                  "child_routers": [
                    {
                      "token1": "So11111111111111111111111111111111111111112",
                      "token1_decimals": 9,
                      "amount1": "1250000000",
                      "token2": "So1ScopePartnerFixture1111111111111111111111",
                      "token2_decimals": 6,
                      "amount2": "156458333333",
                      "program_address": "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
                    },
                    {
                      "token1": "So11111111111111111111111111111111111111112",
                      "token1_decimals": 9,
                      "amount1": "1250000000",
                      "token2": "So1ScopePartnerFixture1111111111111111111111",
                      "token2_decimals": 6,
                      "amount2": "156458333333",
                      "program_address": "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
                    }
                  ]
                }
              ]
            },
            {
              "block_id": 389412901,
              "trans_id": "FixtureTxA111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798052801,
              "time": "2026-12-23T18:26:41.000Z",
              "activity_type": "ACTIVITY_TOKEN_SWAP",
              "from_address": "FixtureWa11et1111111111111111111111111111111",
              "sources": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "platform": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "value": 187.75,
              "routers": [
                {
                  "token1": "So11111111111111111111111111111111111111112",
                  "token1_decimals": 9,
                  "amount1": 1250000000,
                  "amount1_str": "1250000000",
                  "token2": "So1ScopePartnerFixture1111111111111111111111",
                  "token2_decimals": 6,
                  "amount2": 156458333333,
                  "amount2_str": "156458333333"
                }
              ]
            },
            {
              "block_id": 389412901,
              "trans_id": "FixtureTxA111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798052801,
              "time": "2026-12-23T18:26:41.000Z",
              "activity_type": "ACTIVITY_TOKEN_SWAP",
              "from_address": "FixtureWa11et1111111111111111111111111111111",
              "sources": [
                "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
              ],
              "platform": [
                "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
              ],
              "value": 187.75,
              "routers": [
                {
                  "token1": "So11111111111111111111111111111111111111112",
                  "token1_decimals": 9,
                  "amount1": 1250000000,
                  "amount1_str": "1250000000",
                  "token2": "So1ScopePartnerFixture1111111111111111111111",
                  "token2_decimals": 6,
                  "amount2": 156458333333,
                  "amount2_str": "156458333333"
                }
              ]
            },
            {
              "block_id": 389412903,
              "trans_id": "FixtureTxB111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798052802,
              "time": "2026-12-23T18:26:42.000Z",
              "activity_type": "ACTIVITY_TOKEN_SWAP",
              "from_address": "FixtureWa11et2111111111111111111111111111111",
              "sources": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "platform": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "value": 1200,
              "routers": [
                {
                  "token1": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                  "token1_decimals": 6,
                  "amount1": 1200000000,
                  "amount1_str": "1200000000",
                  "token2": "So1ScopePartnerFixture1111111111111111111111",
                  "token2_decimals": 6,
                  "amount2": 1000000000000,
                  "amount2_str": "1000000000000"
                }
              ]
            },
            {
              "block_id": 389412903,
              "trans_id": "FixtureTxB111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798052802,
              "time": "2026-12-23T18:26:42.000Z",
              "activity_type": "ACTIVITY_TOKEN_SWAP",
              "from_address": "FixtureWa11et2111111111111111111111111111111",
              "sources": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "platform": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "value": 1200,
              "routers": [
                {
                  "token1": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                  "token1_decimals": 6,
                  "amount1": 1200000000,
                  "amount1_str": "1200000000",
                  "token2": "So1ScopePartnerFixture1111111111111111111111",
                  "token2_decimals": 6,
                  "amount2": 1000000000000,
                  "amount2_str": "1000000000000"
                }
              ]
            },
            {
              "block_id": 389412904,
              "trans_id": "FixtureTxC111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798052803,
              "time": "2026-12-23T18:26:43.000Z",
              "activity_type": "ACTIVITY_AGG_TOKEN_SWAP",
              "from_address": "FixtureWa11et3111111111111111111111111111111",
              "sources": [
                "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
              ],
              "platform": "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
              "value": 98000.25,
              "routers": [
                {
                  "token1": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                  "token1_decimals": 6,
                  "amount1": 98000250000,
                  "amount1_str": "98000250000",
                  "token2": "So1ScopePartnerFixture1111111111111111111111",
                  "token2_decimals": 6,
                  "amount2": 123456789012345680000,
                  "amount2_str": "123456789012345678901",
                  "child_routers": []
                }
              ]
            },
            {
              "block_id": 389413500,
              "trans_id": "FixtureTxD111111111111111111111111111111111111111111111111111111111111111111111111111111",
              "block_time": 1798053040,
              "time": "2026-12-23T18:30:40.000Z",
              "activity_type": "ACTIVITY_TOKEN_SWAP",
              "from_address": "FixtureWa11et6111111111111111111111111111111",
              "sources": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "platform": [
                "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8"
              ],
              "value": 640.4,
              "routers": [
                {
                  "token1": "So1ScopePartnerFixture1111111111111111111111",
                  "token1_decimals": 6,
                  "amount1": 533666666666,
                  "amount1_str": "533666666666",
                  "token2": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                  "token2_decimals": 6,
                  "amount2": 640400000,
                  "amount2_str": "640400000"
                }
              ]
            }
          ],
          "metadata": {
            "tokens": {
              "So1ScopePartnerFixture1111111111111111111111": {
                "token_address": "So1ScopePartnerFixture1111111111111111111111",
                "token_name": "SolScope Partner Fixture",
                "token_symbol": "FXTR"
              },
              "So11111111111111111111111111111111111111112": {
                "token_address": "So11111111111111111111111111111111111111112",
                "token_name": "Wrapped SOL",
                "token_symbol": "SOL"
              },
              "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": {
                "token_address": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                "token_name": "USD Coin",
                "token_symbol": "USDC"
              }
            }
          }
        }
      },
      "capturedLive": false
    },
    birdeye: {
      "_fixture": {
        "kind": "offline-contract-fixture",
        "partner": "Birdeye Data API",
        "capturedLive": false,
        "note": "Synthetic values arranged in the documented response shape. NOT a captured live mainnet response: addresses, signatures and amounts are illustrative placeholders used to replay SolScope normalization offline.",
        "docs": [
          "https://docs.birdeye.so/reference/get-defi-token_overview",
          "https://docs.birdeye.so/reference/get-defi-token_security",
          "https://docs.birdeye.so/reference/get-defi-v3-token-holder"
        ]
      },
      "mint": "So1ScopePartnerFixture1111111111111111111111",
      "symbol": "FXTR",
      "endpoints": {
        "/defi/token_overview": {
          "success": true,
          "data": {
            "address": "So1ScopePartnerFixture1111111111111111111111",
            "decimals": 6,
            "symbol": "FXTR",
            "name": "SolScope Partner Fixture",
            "liquidity": 20500,
            "lastTradeUnixTime": 1798053040,
            "price": 0.0012,
            "priceChange24hPercent": -14.2,
            "supply": 1000000000,
            "mc": 1200000,
            "holder": 1840,
            "trade24h": 912,
            "v24h": 316666666,
            "v24hUSD": 380000,
            "uniqueWallet24h": 412,
            "numberMarkets": 1
          }
        },
        "/defi/token_security": {
          "success": true,
          "data": {
            "creatorAddress": "FixtureFunder1111111111111111111111111111111",
            "creatorOwnerAddress": null,
            "ownerAddress": null,
            "creationTx": "FixtureTxM111111111111111111111111111111111111111111111111111111111111111111111111111111",
            "creationTime": 1798000000,
            "creationSlot": 389300000,
            "creatorBalance": 20000000,
            "creatorPercentage": 0.02,
            "metaplexUpdateAuthority": "FixtureFunder1111111111111111111111111111111",
            "mutableMetadata": false,
            "top10HolderBalance": 423000000,
            "top10HolderPercent": 0.423,
            "top10UserBalance": 423000000,
            "top10UserPercent": 0.423,
            "isTrueToken": null,
            "totalSupply": 1000000000,
            "preMarketHolder": [],
            "lockInfo": null,
            "freezeable": null,
            "freezeAuthority": null,
            "transferFeeEnable": null,
            "transferFeeData": null,
            "isToken2022": false,
            "nonTransferable": null,
            "jupStrictList": false
          }
        },
        "/defi/v3/token/holder": {
          "success": true,
          "data": {
            "items": [
              {
                "amount": "94000000000000",
                "decimals": 6,
                "mint": "So1ScopePartnerFixture1111111111111111111111",
                "owner": "FixtureWa11et1111111111111111111111111111111",
                "token_account": "FixtureWa11etA111111111111111111111111111111",
                "ui_amount": 94000000
              },
              {
                "amount": "86000000000000",
                "decimals": 6,
                "mint": "So1ScopePartnerFixture1111111111111111111111",
                "owner": "FixtureWa11et2111111111111111111111111111111",
                "token_account": "FixtureWa11etB111111111111111111111111111111",
                "ui_amount": 86000000
              }
            ]
          }
        }
      },
      "crossSources": {
        "dexscreener": {
          "totalLiquidityUsd": 8200,
          "source": "dexscreener:/latest/dex/tokens/:mint (fixture value)"
        },
        "rawRpcMint": {
          "method": "getAccountInfo",
          "owner": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          "dataBase64": "AQAAAKGor7a9xMvS2eDn7vX8AwoRGB8mLTQ7QklQV15lbHN6AIDGpH6NAwAGAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
          "expectedMintAuthority": "Bt3pw7d19dmzPUW5H4iQiqeCsFEb3p5NL9Gp279rkuiR",
          "note": "Synthetic 82-byte SPL mint account with an ACTIVE mintAuthority; decoded locally to prove raw-RPC rescue of the authority field the indexer payload omits."
        }
      }
    }
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
