// SolScope v1.4.5 — SHA-256 Verified Solscan Pro API v2 Level 2 Mainnet Captures (classic script, data only).
// GENERATED from fixtures/live-solscan-captures/solscan-l2-proofs.json — do not hand-edit;
// test/v145.test.js asserts deep-equality, SHA-256 integrity, and zero secret/JWT leakage.
(function (root) {
  "use strict";
  root.SolScopeLiveL2Proofs = {
    "schema": "solscope.live-solscan-l2-proofs.v1",
    "version": "1.4.5",
    "source": "SOLSCAN_PRO_L2_VERIFIED_CAPTURE",
    "capturedAtUtc": "2026-12-24T07:09:19.806Z",
    "planTier": "Solscan Pro API v2 Level 2 (150M CU / 1,000 rpm)",
    "tokens": {
      "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump": {
        "key": "KOLMAS",
        "mint": "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump",
        "symbol": "KolMas",
        "name": "KolMas",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 42,
        "riskTier": "ELEVATED",
        "signalsCompleted": 11,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "CABAL_ALERT",
          "headline": "9 top wallets collapse into 3 independent actors (7 wallets = 2.24% supply)",
          "hasTelemetry": true,
          "analyzedWalletCount": 9,
          "effectiveActorCount": 3,
          "atMostEffectiveActors": 3,
          "collapseRatio": 0.67,
          "rawHhi": 1,
          "effectiveHhi": 5,
          "hhiDelta": 4,
          "walletsWithFunder": 9,
          "walletsWithTiming": 0,
          "walletsWithPublicFunder": 0,
          "excludedPublicFunders": [],
          "creatorLink": {
            "creator": "Gn6NbX4dTyXrVLjSkd2Virq4iNfxtqz2JBG8iDNWdf8G",
            "creatorShort": "Gn6NbX...df8G",
            "createTx": "WxP5JMxXwXzmW4fsSDFePTGpUziJMyR79B2HpPFtcDVi51TNDWarckBvz5UU4bzcE8FELaPt9JkCqTQid5vdnWj",
            "createdTime": 1798067974,
            "accountLabel": null,
            "accountTags": [
              "serial_token_creator",
              "pump.fun"
            ],
            "isSerialCreator": true,
            "isRegulatedIssuer": false,
            "activeAgeDays": 18,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": null,
            "creatorFundedByTx": "HiyGiNr9dzk8vDGFdyLBJPTyBjp76HMJW6D6GVNDtwD6E3JDBBpkShzgT91PBevFZv4kcyBJCLrfM8yDCPm3hkY",
            "creatorIgnoredPublicFunder": "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu",
            "creatorIgnoredPublicFunderLabel": "Bybit Wallet 10",
            "creatorInTopHolders": false,
            "creatorHoldingPct": 0,
            "creatorFundedPdas": [],
            "directFundedHolders": [],
            "sharedFunderHolders": [],
            "linkedHolderCount": 0,
            "linkedPct": 0,
            "detected": false,
            "severity": "WARN",
            "proofTxs": [
              "WxP5JMxXwXzmW4fsSDFePTGpUziJMyR79B2HpPFtcDVi51TNDWarckBvz5UU4bzcE8FELaPt9JkCqTQid5vdnWj",
              "HiyGiNr9dzk8vDGFdyLBJPTyBjp76HMJW6D6GVNDtwD6E3JDBBpkShzgT91PBevFZv4kcyBJCLrfM8yDCPm3hkY"
            ]
          },
          "clusters": [
            {
              "actorId": "ACTOR-1",
              "walletCount": 7,
              "combinedPct": 2.24,
              "edgeTypes": [
                "shared-funder"
              ],
              "slotSpan": null,
              "funders": [
                "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis"
              ],
              "wallets": [
                {
                  "wallet": "3kuT2rsyJZQxQtr5WEGMRi1dCHY5QyFJ3H6USPdSa4LG",
                  "short": "3kuT2r...a4LG",
                  "pct": 0.33,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "4dpbWyKvMBwgiZA4CdhWKrkpdtNfSevDhrcpWQGepxiG7nx8Fz3s8RtAV5QAh81auBTN4rpPXRo5JeaAgusnzE8X",
                  "label": null
                },
                {
                  "wallet": "9FgUEwQVPTttU8s13Aow28dWbhjVZFskVmezeVio3tcd",
                  "short": "9FgUEw...3tcd",
                  "pct": 0.33,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "4dpbWyKvMBwgiZA4CdhWKrkpdtNfSevDhrcpWQGepxiG7nx8Fz3s8RtAV5QAh81auBTN4rpPXRo5JeaAgusnzE8X",
                  "label": null
                },
                {
                  "wallet": "731G4uSdhzHAb2LWT8Ayuj1HSsDx3GDd96o7Cj4W2gLY",
                  "short": "731G4u...2gLY",
                  "pct": 0.32,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "4dpbWyKvMBwgiZA4CdhWKrkpdtNfSevDhrcpWQGepxiG7nx8Fz3s8RtAV5QAh81auBTN4rpPXRo5JeaAgusnzE8X",
                  "label": null
                },
                {
                  "wallet": "FoWnb2HmEC1DqFbynU3amgViMZk4rMEkvX9snXUVDPtr",
                  "short": "FoWnb2...DPtr",
                  "pct": 0.32,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "2ZALxWBTXV4aQDWGGLjiBWejHCmrdNWFEgNiMp9vLkCGKnLwxnWrQNnoBVox3gYPFvT9unq2e7bG15J8Wg5aEiBn",
                  "label": null
                },
                {
                  "wallet": "5nv1EDknN1iQG7DeEz4RGy3cVf8fpnm66xqzUo7RSjVq",
                  "short": "5nv1ED...SjVq",
                  "pct": 0.32,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "bRdCHHfy2SA1Go9p1piyu7kUbZC4b5ddE5GVTA529kveykXgFBDnW6DwWAeDsVewmZee2VWbz7zce2Qf3XA22Dm",
                  "label": null
                },
                {
                  "wallet": "BcUxpjKuXv4c4rd6EAEJabwpX2hA6sqYVfKwDiybUTSg",
                  "short": "BcUxpj...UTSg",
                  "pct": 0.31,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "4qZ2HPyNYJBt8sv4fESxsZaSDWbbdyC7E4uSuR5TCWw3goQef8o52R2yx4CXu3gSs2sVHCsGhRUvJoxPPn5byDMw",
                  "label": null
                },
                {
                  "wallet": "E4yWEGDfMNeZqtjPyKDMYVZpBEuN3VqwQHpWg2Jjkf3c",
                  "short": "E4yWEG...kf3c",
                  "pct": 0.31,
                  "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
                  "fundedByTx": "3EJ8cer4vPNVJL7ZyynfMp4vQpEk2Qc9ion55tgX4vvqs57GQFMrQHDWwWhmgYU4c8ruSEraVF1vDmkaGX1soNbF",
                  "label": null
                }
              ]
            }
          ],
          "edges": [
            {
              "from": "3kuT2rsyJZQxQtr5WEGMRi1dCHY5QyFJ3H6USPdSa4LG",
              "to": "9FgUEwQVPTttU8s13Aow28dWbhjVZFskVmezeVio3tcd",
              "type": "shared-funder"
            },
            {
              "from": "731G4uSdhzHAb2LWT8Ayuj1HSsDx3GDd96o7Cj4W2gLY",
              "to": "9FgUEwQVPTttU8s13Aow28dWbhjVZFskVmezeVio3tcd",
              "type": "shared-funder"
            },
            {
              "from": "731G4uSdhzHAb2LWT8Ayuj1HSsDx3GDd96o7Cj4W2gLY",
              "to": "FoWnb2HmEC1DqFbynU3amgViMZk4rMEkvX9snXUVDPtr",
              "type": "shared-funder"
            },
            {
              "from": "5nv1EDknN1iQG7DeEz4RGy3cVf8fpnm66xqzUo7RSjVq",
              "to": "FoWnb2HmEC1DqFbynU3amgViMZk4rMEkvX9snXUVDPtr",
              "type": "shared-funder"
            },
            {
              "from": "5nv1EDknN1iQG7DeEz4RGy3cVf8fpnm66xqzUo7RSjVq",
              "to": "BcUxpjKuXv4c4rd6EAEJabwpX2hA6sqYVfKwDiybUTSg",
              "type": "shared-funder"
            },
            {
              "from": "BcUxpjKuXv4c4rd6EAEJabwpX2hA6sqYVfKwDiybUTSg",
              "to": "E4yWEGDfMNeZqtjPyKDMYVZpBEuN3VqwQHpWg2Jjkf3c",
              "type": "shared-funder"
            }
          ],
          "nodes": [
            {
              "wallet": "3kuT2rsyJZQxQtr5WEGMRi1dCHY5QyFJ3H6USPdSa4LG",
              "short": "3kuT2r...a4LG",
              "pct": 0.33,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "4dpbWyKvMBwgiZA4CdhWKrkpdtNfSevDhrcpWQGepxiG7nx8Fz3s8RtAV5QAh81auBTN4rpPXRo5JeaAgusnzE8X",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "9FgUEwQVPTttU8s13Aow28dWbhjVZFskVmezeVio3tcd",
              "short": "9FgUEw...3tcd",
              "pct": 0.33,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "4dpbWyKvMBwgiZA4CdhWKrkpdtNfSevDhrcpWQGepxiG7nx8Fz3s8RtAV5QAh81auBTN4rpPXRo5JeaAgusnzE8X",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "731G4uSdhzHAb2LWT8Ayuj1HSsDx3GDd96o7Cj4W2gLY",
              "short": "731G4u...2gLY",
              "pct": 0.32,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "4dpbWyKvMBwgiZA4CdhWKrkpdtNfSevDhrcpWQGepxiG7nx8Fz3s8RtAV5QAh81auBTN4rpPXRo5JeaAgusnzE8X",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "FoWnb2HmEC1DqFbynU3amgViMZk4rMEkvX9snXUVDPtr",
              "short": "FoWnb2...DPtr",
              "pct": 0.32,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "2ZALxWBTXV4aQDWGGLjiBWejHCmrdNWFEgNiMp9vLkCGKnLwxnWrQNnoBVox3gYPFvT9unq2e7bG15J8Wg5aEiBn",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "5nv1EDknN1iQG7DeEz4RGy3cVf8fpnm66xqzUo7RSjVq",
              "short": "5nv1ED...SjVq",
              "pct": 0.32,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "bRdCHHfy2SA1Go9p1piyu7kUbZC4b5ddE5GVTA529kveykXgFBDnW6DwWAeDsVewmZee2VWbz7zce2Qf3XA22Dm",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "GeWUm5hWjb8fbDWfvRqpFPpqdmuLTgVbuh78TZRmeLxY",
              "short": "GeWUm5...eLxY",
              "pct": 0.32,
              "fundedBy": "4qwbgUAntUw6TtJPjEP7cXg5aUuQHWajhMiwduksHmLU",
              "fundedByTx": "2GVXHV2ES11ec3iHTe4CaiW4wtsuRqZwfc4oZyswQzx4sNNF9KPxYjTCdPEYofFRyiJMTi2qfJXi6B7zdN7grxdC",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "72s1qYZUzbLpZ6seuCxce7QmW5iJ8dy9etFbifHNWrZM",
              "short": "72s1qY...WrZM",
              "pct": 0.31,
              "fundedBy": "EQDrqSCWJC4WEZaUSEwzP7kQnWUcCHQjjA6qYtLNpvAZ",
              "fundedByTx": "upWG1Vk3xUiMrrgTHSs1RjBYBfykKrCbn6bnoyPG7ZFDmAt81dJ73z8A6RYd6JwVx3JjNZwqLJJWM43jX1En4QG",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "BcUxpjKuXv4c4rd6EAEJabwpX2hA6sqYVfKwDiybUTSg",
              "short": "BcUxpj...UTSg",
              "pct": 0.31,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "4qZ2HPyNYJBt8sv4fESxsZaSDWbbdyC7E4uSuR5TCWw3goQef8o52R2yx4CXu3gSs2sVHCsGhRUvJoxPPn5byDMw",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "E4yWEGDfMNeZqtjPyKDMYVZpBEuN3VqwQHpWg2Jjkf3c",
              "short": "E4yWEG...kf3c",
              "pct": 0.31,
              "fundedBy": "FzbRtZGTzKbdpKAoJ3T9e89GwQTFaKeh3bfm2eNkPNis",
              "fundedByTx": "3EJ8cer4vPNVJL7ZyynfMp4vQpEk2Qc9ion55tgX4vvqs57GQFMrQHDWwWhmgYU4c8ruSEraVF1vDmkaGX1soNbF",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "1D",
          "holdersStart": null,
          "holdersEnd": null,
          "holdersChangePct": null,
          "supplyChangePct": null,
          "priceDrawdownPct": 0,
          "historyDaysCount": 0,
          "candleCount": 9,
          "historySeries": [],
          "priceSeries": [
            {
              "time": 202612232300,
              "open": 0.000002038567,
              "high": 0.0000037129626,
              "low": 0.000002038567,
              "close": 0.0000028981397,
              "volume": 1370.643337990606
            },
            {
              "time": 202612240000,
              "open": 0.0000028981397,
              "high": 0.000012558894,
              "low": 0.0000028309582,
              "close": 0.0000106676835,
              "volume": 12170.022538787038
            },
            {
              "time": 202612240100,
              "open": 0.0000106676835,
              "high": 0.00007163197,
              "low": 0.0000106676835,
              "close": 0.000055772507,
              "volume": 141223.90185503755
            },
            {
              "time": 202612240200,
              "open": 0.000055772507,
              "high": 0.00011313464,
              "low": 0.000049918508,
              "close": 0.00010929541,
              "volume": 175089.63402671905
            },
            {
              "time": 202612240300,
              "open": 0.00010929541,
              "high": 0.00013182672,
              "low": 0.00006401026,
              "close": 0.00007089266,
              "volume": 66403.12979988527
            },
            {
              "time": 202612240400,
              "open": 0.00007089266,
              "high": 0.0005368985,
              "low": 0.00006919508,
              "close": 0.0003264118,
              "volume": 284495.1775273327
            },
            {
              "time": 202612240500,
              "open": 0.0003264118,
              "high": 0.00044552473,
              "low": 0.00014436117,
              "close": 0.00024718652,
              "volume": 345462.8798466947
            },
            {
              "time": 202612240600,
              "open": 0.00024718652,
              "high": 0.0013543847,
              "low": 0.00020726494,
              "close": 0.00044458255,
              "volume": 548480.6521428624
            },
            {
              "time": 202612240700,
              "open": 0.00044458255,
              "high": 0.0005131273,
              "low": 0.00044393857,
              "close": 0.0004959122,
              "volume": 8505.45698240482
            }
          ]
        },
        "snapshotSha256": "2892d7780db27faf1759cb33c57834d475f7a6d81e8c903484f095077d770875"
      },
      "CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp": {
        "key": "GTR",
        "mint": "CatEvkKVmK2fsiVJZ3EzEBuCW8bmNoHKxsXvbBggdebp",
        "symbol": "GTR",
        "name": "GETTR Token",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/token/historical-data",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 46,
        "riskTier": "ELEVATED",
        "signalsCompleted": 14,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "INDEPENDENT_PASS",
          "headline": "8 top wallets inspected (funder 5/8, CEX-filtered 0, timing 0/8): no shared-funder or <=30-slot co-buy links detected (1 off-curve escrow/vesting PDA excluded from EOA cabal checks)",
          "hasTelemetry": true,
          "analyzedWalletCount": 8,
          "effectiveActorCount": 8,
          "atMostEffectiveActors": 8,
          "collapseRatio": 0,
          "rawHhi": 7671,
          "effectiveHhi": 7671,
          "hhiDelta": 0,
          "walletsWithFunder": 5,
          "walletsWithTiming": 0,
          "walletsWithPublicFunder": 0,
          "excludedPublicFunders": [],
          "creatorLink": {
            "creator": "7cjjMgKTfEp7MrLEeX2fopZwUY5wWQV5xVzQgmu6QHtF",
            "creatorShort": "7cjjMg...QHtF",
            "createTx": "55jWNEbdp3EuweRWSSdRUvuox7zSUep6kXEPAR5MHP3fP24Ze5adaE1baWHT3RCu3bJ3FdgXsHdgnjygZAPTsuZD",
            "createdTime": 1770234622,
            "accountLabel": null,
            "accountTags": [
              "token_creator"
            ],
            "isSerialCreator": false,
            "isRegulatedIssuer": false,
            "activeAgeDays": 324,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": null,
            "creatorFundedByTx": "5LTMqDrAJcUfhpBbKz3DHyrujW6zMibhQKspwhoX7NtjMudNFF5943C23rTLAUUXbk4MiYCBLz9KQyVcXfwhUwo7",
            "creatorIgnoredPublicFunder": "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE",
            "creatorIgnoredPublicFunderLabel": "Coinbase Hot Wallet 2",
            "creatorInTopHolders": false,
            "creatorHoldingPct": 0,
            "creatorFundedPdas": [
              {
                "wallet": "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM",
                "short": "47dGuh...w8MM",
                "pct": 87.56,
                "ownerType": "unverified-pda",
                "pdaKind": "self-owned-token-escrow",
                "fundedByTx": "5gY8fFLe2ULBLeCTFpg4rEJjsemmVYXeW1FZnG99vSsXzuwEqvzGErhtg6VAGKHGdknEE2Pk2d3TYWfHgo5ntPtP",
                "reason": "off_curve_pda_or_escrow_excluded"
              }
            ],
            "directFundedHolders": [],
            "sharedFunderHolders": [],
            "linkedHolderCount": 0,
            "linkedPct": 0,
            "detected": false,
            "severity": "NONE",
            "proofTxs": [
              "55jWNEbdp3EuweRWSSdRUvuox7zSUep6kXEPAR5MHP3fP24Ze5adaE1baWHT3RCu3bJ3FdgXsHdgnjygZAPTsuZD",
              "5LTMqDrAJcUfhpBbKz3DHyrujW6zMibhQKspwhoX7NtjMudNFF5943C23rTLAUUXbk4MiYCBLz9KQyVcXfwhUwo7",
              "5gY8fFLe2ULBLeCTFpg4rEJjsemmVYXeW1FZnG99vSsXzuwEqvzGErhtg6VAGKHGdknEE2Pk2d3TYWfHgo5ntPtP"
            ]
          },
          "clusters": [],
          "edges": [],
          "nodes": [
            {
              "wallet": "47dGuhznRMizGjpFVoCg87ub4EkPKZemFwLq6a37w8MM",
              "short": "47dGuh...w8MM",
              "pct": 87.56,
              "fundedBy": "7cjjMgKTfEp7MrLEeX2fopZwUY5wWQV5xVzQgmu6QHtF",
              "fundedByTx": "5gY8fFLe2ULBLeCTFpg4rEJjsemmVYXeW1FZnG99vSsXzuwEqvzGErhtg6VAGKHGdknEE2Pk2d3TYWfHgo5ntPtP",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": false,
              "ownerType": "unverified-pda",
              "pdaKind": "self-owned-token-escrow",
              "label": null
            },
            {
              "wallet": "97cXgRj9KSnvaQ49Vnd2TA9u4jzxH6cwr6jVbfqEbDdn",
              "short": "97cXgR...bDdn",
              "pct": 1.23,
              "fundedBy": null,
              "fundedByTx": null,
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "67qdsuv6HSB4qMXweJ7DHzYjoWkJbvCUGU6vwKuQ9P3e",
              "short": "67qdsu...9P3e",
              "pct": 1.1,
              "fundedBy": "3bCf3Pa757EasnQMcnfdXDhGjv6wJdNE4hbCKJKGCwWM",
              "fundedByTx": "3h18r91g9iudaXmRiRxQ6Em7rzCBW5pcHrdzRaeZCxJkTzd9MrjRwG6zVU4AkM1bWLQe9LJVWLf87EqUuYcqMsYu",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "AH8jQbrxYozHiJwxVgsW8Bxqd8p1q2Bm23NNQoEJ6E9h",
              "short": "AH8jQb...6E9h",
              "pct": 1.04,
              "fundedBy": null,
              "fundedByTx": null,
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "GJykVvYCZiAodgf5TS1bW3zoTAzNdRGSRe5EXT8EzKn9",
              "short": "GJykVv...zKn9",
              "pct": 0.03,
              "fundedBy": "Hs9vMks6oNgKw5a7NmJUBZiq2p9H3jsrwauChxzzYhVQ",
              "fundedByTx": "3rTQSB2NgUCCLizCCRPam46vHHwwGxvLENxUsNvjxV27LmNpGHTzYQAhVCqUzxHykbfjLMcjQmaWSqQiVYoeDucQ",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "8aDdLLGcfXX23qKBqLQLviGbL4U3VNxcV68RZTC1aiHo",
              "short": "8aDdLL...aiHo",
              "pct": 0.03,
              "fundedBy": "3zywgibr9QefT5iY8MYjAUnp53Lvn5LiwALCTc8ewkUd",
              "fundedByTx": "2HG851HHw4VAmGuiNpdu48zAd2v6jYAjFQigZKPfYZdr9FfQF58WPp8rjWxwbMPLovu5m65HMAoZ5fZLGwJddyou",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "BvQnmEZkUJxsRE3rFm2JToEn3dos85wdbQHHn7qypmvR",
              "short": "BvQnmE...pmvR",
              "pct": 0.02,
              "fundedBy": "Grr9WnZdcetQywtFXog81UhqmnJyvFhb4AT3ipw44mZP",
              "fundedByTx": "5YEMUzVy38Vz7fNEtYYhb8nXftVbzicguSSTpQCmViZYpprNWDReaoLUvo3cghypUHatydaLqnxK5rZtqcC4n7iC",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "DK8pr3wkFSq2dDkNnZfLiDZjrAu5NXzxcFBtQv8hSTma",
              "short": "DK8pr3...STma",
              "pct": 0.02,
              "fundedBy": null,
              "fundedByTx": null,
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "30D",
          "holdersStart": null,
          "holdersEnd": null,
          "holdersChangePct": null,
          "supplyChangePct": -7.119606832214558e-9,
          "priceDrawdownPct": -48.53560372279746,
          "historyDaysCount": 29,
          "candleCount": 107,
          "historySeries": [
            {
              "date": "20261125",
              "holders": 0,
              "supply": 9579999997.53401,
              "volumeUsd": 49899.716796875
            },
            {
              "date": "20261126",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 45987.6953125
            },
            {
              "date": "20261127",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 21862.4501953125
            },
            {
              "date": "20261128",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 36980.5751953125
            },
            {
              "date": "20261129",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 30907.5927734375
            },
            {
              "date": "20261130",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 23617.3876953125
            },
            {
              "date": "20261201",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 33802.0126953125
            },
            {
              "date": "20261202",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 39689.193359375
            },
            {
              "date": "20261203",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 77567.58203125
            },
            {
              "date": "20261204",
              "holders": 0,
              "supply": 9579999996.853975,
              "volumeUsd": 145973.6953125
            },
            {
              "date": "20261205",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 232429.38671875
            },
            {
              "date": "20261206",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 55479.3671875
            },
            {
              "date": "20261207",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 26377.5791015625
            },
            {
              "date": "20261208",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 103031.63671875
            },
            {
              "date": "20261209",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 26715.4013671875
            },
            {
              "date": "20261210",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 21500.3681640625
            },
            {
              "date": "20261211",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 74205.712890625
            },
            {
              "date": "20261212",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 29467.6337890625
            },
            {
              "date": "20261213",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 21874.1162109375
            },
            {
              "date": "20261214",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 274830.703125
            },
            {
              "date": "20261215",
              "holders": 0,
              "supply": 9579999996.853737,
              "volumeUsd": 319138.71875
            },
            {
              "date": "20261216",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 49130.662109375
            },
            {
              "date": "20261217",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 58301.791015625
            },
            {
              "date": "20261218",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 29582.833984375
            },
            {
              "date": "20261219",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 65575.107421875
            },
            {
              "date": "20261220",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 15863.0146484375
            },
            {
              "date": "20261221",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 46988.541015625
            },
            {
              "date": "20261222",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 91292.83984375
            },
            {
              "date": "20261223",
              "holders": 0,
              "supply": 9579999996.851952,
              "volumeUsd": 267021.4765625
            }
          ],
          "priceSeries": [
            {
              "time": 202611250000,
              "open": 0.15461451,
              "high": 0.15998624,
              "low": 0.1531401,
              "close": 0.15935966,
              "volume": 49869.31052724575
            },
            {
              "time": 202611260000,
              "open": 0.15935966,
              "high": 0.1636392,
              "low": 0.15867911,
              "close": 0.16046132,
              "volume": 45950.97942796731
            },
            {
              "time": 202611270000,
              "open": 0.16046132,
              "high": 0.16204663,
              "low": 0.1597342,
              "close": 0.1610345,
              "volume": 21855.827318635344
            },
            {
              "time": 202611280000,
              "open": 0.1610345,
              "high": 0.16513962,
              "low": 0.16024134,
              "close": 0.16277063,
              "volume": 36949.63495857299
            },
            {
              "time": 202611290000,
              "open": 0.16277063,
              "high": 0.16277063,
              "low": 0.15744406,
              "close": 0.15938623,
              "volume": 30786.016461779513
            },
            {
              "time": 202611300000,
              "open": 0.15938623,
              "high": 0.16041705,
              "low": 0.15711035,
              "close": 0.15938006,
              "volume": 23603.816231078403
            },
            {
              "time": 202612010000,
              "open": 0.15938006,
              "high": 0.15947147,
              "low": 0.15447986,
              "close": 0.15675923,
              "volume": 33781.71458447889
            },
            {
              "time": 202612020000,
              "open": 0.15675923,
              "high": 0.15831745,
              "low": 0.15071553,
              "close": 0.15538134,
              "volume": 39529.87242513575
            },
            {
              "time": 202612030000,
              "open": 0.15538134,
              "high": 0.15636112,
              "low": 0.14820844,
              "close": 0.1535255,
              "volume": 77489.29950295098
            },
            {
              "time": 202612040000,
              "open": 0.1535255,
              "high": 0.15441024,
              "low": 0.13403402,
              "close": 0.14117342,
              "volume": 144298.43352246433
            },
            {
              "time": 202612050000,
              "open": 0.14117342,
              "high": 0.14822304,
              "low": 0.14022635,
              "close": 0.1427674,
              "volume": 95795.78015159199
            },
            {
              "time": 202612060000,
              "open": 0.1427674,
              "high": 0.14460853,
              "low": 0.1355342,
              "close": 0.14107697,
              "volume": 55095.28335509789
            },
            {
              "time": 202612070000,
              "open": 0.14107697,
              "high": 0.14228848,
              "low": 0.13988711,
              "close": 0.14065817,
              "volume": 26366.275843413285
            },
            {
              "time": 202612080000,
              "open": 0.14065817,
              "high": 0.14156666,
              "low": 0.12581049,
              "close": 0.13391078,
              "volume": 101416.41310406971
            },
            {
              "time": 202612090000,
              "open": 0.13391078,
              "high": 0.13582307,
              "low": 0.1305348,
              "close": 0.13554892,
              "volume": 26654.869784152517
            },
            {
              "time": 202612100000,
              "open": 0.13554892,
              "high": 0.13630411,
              "low": 0.1326922,
              "close": 0.1326922,
              "volume": 21480.724906112424
            },
            {
              "time": 202612110000,
              "open": 0.1326922,
              "high": 0.1334698,
              "low": 0.1235328,
              "close": 0.12687802,
              "volume": 73860.98158623712
            },
            {
              "time": 202612120000,
              "open": 0.12687802,
              "high": 0.1271148,
              "low": 0.122381285,
              "close": 0.122806676,
              "volume": 29361.284539281092
            },
            {
              "time": 202612130000,
              "open": 0.122806676,
              "high": 0.123808905,
              "low": 0.11943033,
              "close": 0.12063625,
              "volume": 21869.851831558983
            },
            {
              "time": 202612140000,
              "open": 0.12063625,
              "high": 0.12094953,
              "low": 0.08418366,
              "close": 0.09279724,
              "volume": 273860.23996687355
            },
            {
              "time": 202612150000,
              "open": 0.09279724,
              "high": 0.0946398,
              "low": 0.040256016,
              "close": 0.073662125,
              "volume": 318149.89855513524
            },
            {
              "time": 202612160000,
              "open": 0.073662125,
              "high": 0.07775472,
              "low": 0.07120282,
              "close": 0.0743047,
              "volume": 48893.88560142503
            },
            {
              "time": 202612170000,
              "open": 0.0743047,
              "high": 0.09125383,
              "low": 0.0743047,
              "close": 0.08357191,
              "volume": 58029.244625734835
            },
            {
              "time": 202612180000,
              "open": 0.08357191,
              "high": 0.08547509,
              "low": 0.080046535,
              "close": 0.08167557,
              "volume": 29554.499249599972
            },
            {
              "time": 202612190000,
              "open": 0.08167557,
              "high": 0.08435587,
              "low": 0.06722424,
              "close": 0.075695276,
              "volume": 63506.47386278906
            },
            {
              "time": 202612200000,
              "open": 0.075695276,
              "high": 0.07622762,
              "low": 0.07125696,
              "close": 0.07404725,
              "volume": 15703.531709023613
            },
            {
              "time": 202612210000,
              "open": 0.07404725,
              "high": 0.07749501,
              "low": 0.070529774,
              "close": 0.075574085,
              "volume": 46783.88720691113
            },
            {
              "time": 202612220000,
              "open": 0.075574085,
              "high": 0.09004346,
              "low": 0.07292834,
              "close": 0.08771861,
              "volume": 90851.14233584504
            },
            {
              "time": 202612230000,
              "open": 0.08771861,
              "high": 0.123940945,
              "low": 0.08566491,
              "close": 0.103616014,
              "volume": 263951.1558939353
            },
            {
              "time": 202612240000,
              "open": 0.103616014,
              "high": 0.16156046,
              "low": 0.103333175,
              "close": 0.15040863,
              "volume": 444724.34889746906
            }
          ]
        },
        "snapshotSha256": "566525def7edddf2d55044428b6ea044c3e99f93c8ea4736b73eeff6750272b7"
      },
      "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump": {
        "key": "JUNE",
        "mint": "4zNvaRvz75H8GvNEzKJ1vBoAgBJd7zvC4gqpNdxjpump",
        "symbol": "JUNE",
        "name": "JUNE",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 42,
        "riskTier": "ELEVATED",
        "signalsCompleted": 10,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "UNAVAILABLE",
          "headline": "Wallet-cluster forensics inconclusive (8/9 funded via public CEX/bridge hot wallets: ChangeNow: Hot Wallet 1, Gate Hot Wallet (u6PJ8), SideShift: Hot Wallet, Relay: Solver — 0 false Sybil merges)",
          "hasTelemetry": false,
          "analyzedWalletCount": 9,
          "effectiveActorCount": 9,
          "atMostEffectiveActors": 9,
          "collapseRatio": 0,
          "rawHhi": 15,
          "effectiveHhi": 15,
          "hhiDelta": 0,
          "walletsWithFunder": 1,
          "walletsWithTiming": 0,
          "walletsWithPublicFunder": 8,
          "excludedPublicFunders": [
            {
              "funder": "B48kNVXs4YK4amkBCH2XokQiv1SeiVQGHDR17xDeKAAn",
              "label": "ChangeNow: Hot Wallet 1",
              "walletCount": 2
            },
            {
              "funder": "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
              "label": "Gate Hot Wallet (u6PJ8)",
              "walletCount": 2
            },
            {
              "funder": "ABNL41SwMLVRaCq6okEWsWyvLwm56nazUNwMrTHgmuyf",
              "label": "SideShift: Hot Wallet",
              "walletCount": 2
            },
            {
              "funder": "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe",
              "label": "Relay: Solver",
              "walletCount": 2
            }
          ],
          "creatorLink": {
            "creator": "CznPgJz4AzXm64D3seXvHUHymkFZzK4HkDhNivfbUMRV",
            "creatorShort": "CznPgJ...UMRV",
            "createTx": "3VBYixLBGBuc5SsM22wBwnYhP5EHtepjiQ2NeUhkijVAurbgqWmL2NjnPmjLRSFVuWjFo56JFeCo2cxktCTdUCa6",
            "createdTime": 1798081429,
            "accountLabel": null,
            "accountTags": [
              "token_creator",
              "pump.fun"
            ],
            "isSerialCreator": false,
            "isRegulatedIssuer": false,
            "activeAgeDays": 69,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": null,
            "creatorFundedByTx": "4ND8FwJ1eRbVHwxdThCsYCcjbeH4aYUfyqVxncFUs3h3WGpBzpC57LvwoP4WKDoJXu23nm28wGwndwfRezGoFjT8",
            "creatorIgnoredPublicFunder": "A77HErqtfN1hLLpvZ9pCtu66FEtM8BveoaKbbMoZ4RiR",
            "creatorIgnoredPublicFunderLabel": "Bitget Exchange",
            "creatorInTopHolders": false,
            "creatorHoldingPct": 0,
            "creatorFundedPdas": [],
            "directFundedHolders": [],
            "sharedFunderHolders": [],
            "linkedHolderCount": 0,
            "linkedPct": 0,
            "detected": false,
            "severity": "NONE",
            "proofTxs": [
              "3VBYixLBGBuc5SsM22wBwnYhP5EHtepjiQ2NeUhkijVAurbgqWmL2NjnPmjLRSFVuWjFo56JFeCo2cxktCTdUCa6",
              "4ND8FwJ1eRbVHwxdThCsYCcjbeH4aYUfyqVxncFUs3h3WGpBzpC57LvwoP4WKDoJXu23nm28wGwndwfRezGoFjT8"
            ]
          },
          "clusters": [],
          "edges": [],
          "nodes": [
            {
              "wallet": "4VRrnbtSs4yEKtsaqRXBu2evq9rhp3utXDsRgm16k5dd",
              "short": "4VRrnb...k5dd",
              "pct": 1.33,
              "fundedBy": null,
              "fundedByTx": "5gkVbjsVmZcDRLYveFKXKsuejw5YZqi5XNiWTEXTGJ6pkCbf8zhFoL4ZeN585NNhnvEL4dkrKBVHmxoXCUUErRcc",
              "ignoredFunder": "B48kNVXs4YK4amkBCH2XokQiv1SeiVQGHDR17xDeKAAn",
              "ignoredFunderLabel": "ChangeNow: Hot Wallet 1",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "FCm5X8pHNEqRQnJaH6oJ9DPx2H4cFWghZNk4W6Ay2Kyd",
              "short": "FCm5X8...2Kyd",
              "pct": 1.32,
              "fundedBy": null,
              "fundedByTx": "4yeEh3xgfTbKouCXRpDerCwmrqWgP5nkostSPr9ZmNiCLf1MTYZQXjZe16qssd2AZLNQ4EYJkuxTTyCwmh9fTwuv",
              "ignoredFunder": "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
              "ignoredFunderLabel": "Gate Hot Wallet (u6PJ8)",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "CAkSYfLgTo2q1buErdoj2PCWnd9fkhzAuZ2u5V7FgsZE",
              "short": "CAkSYf...gsZE",
              "pct": 1.32,
              "fundedBy": null,
              "fundedByTx": "2GU4FGpxi3jum1q7oKa4LNtRpftG2JzmByiaFx4KSf2noy6dnicNKQxdiC4DqfxqmWa2KNNdd3ZJSxbT7nfo3dSR",
              "ignoredFunder": "ABNL41SwMLVRaCq6okEWsWyvLwm56nazUNwMrTHgmuyf",
              "ignoredFunderLabel": "SideShift: Hot Wallet",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "9cDDgXYxtSsBZz6wk4j6Gx51Rxg2oEAAgwNLppqEqjya",
              "short": "9cDDgX...qjya",
              "pct": 1.32,
              "fundedBy": null,
              "fundedByTx": "21CGigLwQsJinT7JsvwU7t1B9hE1oaDDVkpC584YDH96GDR9KjXkFxuoefiA64z5L2EfzCwQbUsAT7PmQoummUEd",
              "ignoredFunder": "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
              "ignoredFunderLabel": "Gate Hot Wallet (u6PJ8)",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "H18JuzaKGDQrBfPLRxF9C2KThnRkPrWNUpWNsdbr44ef",
              "short": "H18Juz...44ef",
              "pct": 1.31,
              "fundedBy": "4QanDKHnjQpGpRL6UVy1TzhUKaqYZidxczpTSXXBeNCu",
              "fundedByTx": "3h5jkVVP1ReqDPNLBafRoGb4mbKgTz97HjT4NoTGNWgJUpShh9xZrbGpjj2qJRwVv5bNnoHM9bJpT2bAEPqUYjMA",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "Av9EdNMJzcC5YwpbWrX1HQ6KFCLdEgxQcbQVEeURdAYP",
              "short": "Av9EdN...dAYP",
              "pct": 1.3,
              "fundedBy": null,
              "fundedByTx": "54byw4DdhaCKyQ1fJKFDvQAezAyuqWP54gyy9CPRADgnrTbMrRUTA4pFKCxD9a1etaA9h1bRSUd4ikGd1pYB8b2g",
              "ignoredFunder": "B48kNVXs4YK4amkBCH2XokQiv1SeiVQGHDR17xDeKAAn",
              "ignoredFunderLabel": "ChangeNow: Hot Wallet 1",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "HbwgBfGo1tGxRobZF7BL4vKwD2JREJXYQXZC3o9XyUo6",
              "short": "HbwgBf...yUo6",
              "pct": 1.28,
              "fundedBy": null,
              "fundedByTx": "2YD3VVrsknjYnUoKdgsyQo99yXmvHgSGEu7t579stHzPSxkSpjG41tss68NAzPJGFRZW4YqHLWr7FejFCKbdmyHb",
              "ignoredFunder": "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe",
              "ignoredFunderLabel": "Relay: Solver",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "BTLdD6Vw9LSE3rKoRmUqkjzBpQSBxgYyjMSkLwcBMkNz",
              "short": "BTLdD6...MkNz",
              "pct": 1.27,
              "fundedBy": null,
              "fundedByTx": "3LqdAGSFA2dT8V3VDG1Afr2fYR4Ac9u1hZ6U8nvM64TmyGwuLuYb9dz5RUwt73TbJbsBb4MX9WUTTHGjoRPtTmNU",
              "ignoredFunder": "F7p3dFrjRTbtRp8FRF6qHLomXbKRBzpvBLjtQcfcgmNe",
              "ignoredFunderLabel": "Relay: Solver",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "GVjwUqQCx4VofGTJyc2YUowfUQuSMCF9US4cdoQCTTRm",
              "short": "GVjwUq...TTRm",
              "pct": 1.24,
              "fundedBy": null,
              "fundedByTx": "4qg4qv3BDEHCDtYyptZYv8ZCHUFs9ovAKKYPDcQ51KZCv4g5TRjDEwvDbpVDGLSzTHBaYrNc7WKe1mhNTWvUXY5A",
              "ignoredFunder": "ABNL41SwMLVRaCq6okEWsWyvLwm56nazUNwMrTHgmuyf",
              "ignoredFunderLabel": "SideShift: Hot Wallet",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "1D",
          "holdersStart": null,
          "holdersEnd": null,
          "holdersChangePct": null,
          "supplyChangePct": null,
          "priceDrawdownPct": -3.798582293769505,
          "historyDaysCount": 0,
          "candleCount": 5,
          "historySeries": [],
          "priceSeries": [
            {
              "time": 202612240300,
              "open": 0.00005906723,
              "high": 0.0012846104,
              "low": 0.00005906723,
              "close": 0.00095479045,
              "volume": 880422.7343330849
            },
            {
              "time": 202612240400,
              "open": 0.00095479045,
              "high": 0.0013414314,
              "low": 0.00075866777,
              "close": 0.0012100105,
              "volume": 107001.7921697793
            },
            {
              "time": 202612240500,
              "open": 0.0012100105,
              "high": 0.0019880799,
              "low": 0.0010407892,
              "close": 0.0012697553,
              "volume": 167801.87678144165
            },
            {
              "time": 202612240600,
              "open": 0.0012697553,
              "high": 0.0015255582,
              "low": 0.0011761744,
              "close": 0.0012695458,
              "volume": 73748.20877864314
            },
            {
              "time": 202612240700,
              "open": 0.0012695458,
              "high": 0.0012909379,
              "low": 0.0011724572,
              "close": 0.0012215226,
              "volume": 8246.891240393761
            }
          ]
        },
        "snapshotSha256": "e97eb6d6abea7a8e31670a71439a8d1b547380f261f29882ac77ab67e1a7b374"
      },
      "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa": {
        "key": "WHOOPZEE",
        "mint": "68ZWJjjnxdnLD7p9A2qrGtSjUdNQJFW29B9haqZdTXKa",
        "symbol": "WHOOPZEE",
        "name": "WHOOPZEE!",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 75,
        "riskTier": "CRITICAL",
        "signalsCompleted": 14,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "CABAL_ALERT",
          "headline": "CREATOR-LINKED CABAL: deployer 9VseZ8...13tL directly funded 2 top EOA holder(s) (4.67% combined supply)",
          "hasTelemetry": true,
          "analyzedWalletCount": 9,
          "effectiveActorCount": 5,
          "atMostEffectiveActors": 5,
          "collapseRatio": 0.44,
          "rawHhi": 79,
          "effectiveHhi": 158,
          "hhiDelta": 79,
          "walletsWithFunder": 8,
          "walletsWithTiming": 2,
          "walletsWithPublicFunder": 1,
          "excludedPublicFunders": [
            {
              "funder": "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
              "label": "Binance 2",
              "walletCount": 1
            }
          ],
          "creatorLink": {
            "creator": "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL",
            "creatorShort": "9VseZ8...13tL",
            "createTx": "28AkH5W7T8SQHLeKfxu3iRkpeqUuWbvp5H2o16SmWmY4Z8VJRybyPXPrzUtjfHXcCxyDgY9k93CY1URZRhV7Nv7F",
            "createdTime": 1797620398,
            "accountLabel": null,
            "accountTags": [
              "token_creator",
              "raydium_launchpad"
            ],
            "isSerialCreator": false,
            "isRegulatedIssuer": false,
            "activeAgeDays": 687,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": null,
            "creatorFundedByTx": "4AqvhaTZkUygBSaQnTNXqaRne1PfENmLpjed5bQSBH6LGSWUXJ4bbvxuNiDYx4hDZYwE25WSZFL2bdFyFBL2xWJL",
            "creatorIgnoredPublicFunder": "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE",
            "creatorIgnoredPublicFunderLabel": "Coinbase Hot Wallet 2",
            "creatorInTopHolders": false,
            "creatorHoldingPct": 0,
            "creatorFundedPdas": [],
            "directFundedHolders": [
              {
                "wallet": "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr",
                "short": "9Lg1GC...9Uyr",
                "pct": 2.38,
                "fundedByTx": "4i7WENUqMBnCFu5tMVH51jKk4eWFGmVQocio8ZDuTGBkNMgLrbZohpxtKWHXQschQZfknSvQGuNG9FzpQwPUasiU"
              },
              {
                "wallet": "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo",
                "short": "CW2NV3...KiPo",
                "pct": 2.29,
                "fundedByTx": "4GD3bwFHgmNjVsarEkx7sGCsj4GsQB6jSYFkdgcttC6xSfuXMzNh6WEsNBeHJ9yp4Joqj1hFhMZ57d6ipTawYcdT"
              }
            ],
            "sharedFunderHolders": [],
            "linkedHolderCount": 2,
            "linkedPct": 4.67,
            "detected": true,
            "severity": "CRITICAL",
            "proofTxs": [
              "28AkH5W7T8SQHLeKfxu3iRkpeqUuWbvp5H2o16SmWmY4Z8VJRybyPXPrzUtjfHXcCxyDgY9k93CY1URZRhV7Nv7F",
              "4AqvhaTZkUygBSaQnTNXqaRne1PfENmLpjed5bQSBH6LGSWUXJ4bbvxuNiDYx4hDZYwE25WSZFL2bdFyFBL2xWJL",
              "4i7WENUqMBnCFu5tMVH51jKk4eWFGmVQocio8ZDuTGBkNMgLrbZohpxtKWHXQschQZfknSvQGuNG9FzpQwPUasiU",
              "4GD3bwFHgmNjVsarEkx7sGCsj4GsQB6jSYFkdgcttC6xSfuXMzNh6WEsNBeHJ9yp4Joqj1hFhMZ57d6ipTawYcdT"
            ]
          },
          "clusters": [
            {
              "actorId": "ACTOR-1",
              "walletCount": 3,
              "combinedPct": 9.19,
              "edgeTypes": [
                "shared-funder",
                "direct-funder-holder"
              ],
              "slotSpan": null,
              "funders": [
                "9bc61xemFMSZBsQZp59zQppw3sGXrPhRkxrdVBtip6om",
                "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm"
              ],
              "wallets": [
                {
                  "wallet": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
                  "short": "F34LNY...vQDm",
                  "pct": 4.11,
                  "fundedBy": "9bc61xemFMSZBsQZp59zQppw3sGXrPhRkxrdVBtip6om",
                  "fundedByTx": "2AimYU1cPzeu8NL34Y3kMzGArYhwpeZMJpveVuCXvRAxKdhUMz6hSFJUF7dGCLqQjdZHXxnUfjNrDEqBwatTfHTw",
                  "label": null
                },
                {
                  "wallet": "22kMqDHeUKW9wfKtY3KZUa2H49eZggYyvEiXRHJtprd1",
                  "short": "22kMqD...prd1",
                  "pct": 2.79,
                  "fundedBy": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
                  "fundedByTx": "5vt5NfjKxN1dPvr7NpfwHQaYqw8JJJdFHuJApQ1fDqqnXZtTFuiWiC3KVAWvTVQBF3NdFLJcRTXYR88WFMVk7xhM",
                  "label": null
                },
                {
                  "wallet": "Awyx6XpCUgasYLryMCv9Z9eBBd1KDWJLoxFdLKz1RDPB",
                  "short": "Awyx6X...RDPB",
                  "pct": 2.29,
                  "fundedBy": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
                  "fundedByTx": "4J2A1M97RYrnhwGhqCb6He3PhzFCGzL82LbUZte5oyCmfYvrj1aqocwMi5RwSkTx1sctQFQRFB4oEqXtuhohS2fa",
                  "label": null
                }
              ]
            },
            {
              "actorId": "ACTOR-2",
              "walletCount": 2,
              "combinedPct": 5.3,
              "edgeTypes": [
                "direct-funder-holder"
              ],
              "slotSpan": null,
              "funders": [
                "AJRdsedvs77BGsoZHmvXGmd54s2c61SXZdD4yuHQf8KL"
              ],
              "wallets": [
                {
                  "wallet": "AJRdsedvs77BGsoZHmvXGmd54s2c61SXZdD4yuHQf8KL",
                  "short": "AJRdse...f8KL",
                  "pct": 2.85,
                  "fundedBy": null,
                  "fundedByTx": "5W8n7fjLxiwYyDdj8ESY9btWCmVbjRzaFoxPxD45TvKoW4uUHfSzZdkhwGvKoPynkktei62AJMM4Wmy1fXsgH5SW",
                  "label": null
                },
                {
                  "wallet": "Gh91dBAdi1uKDn5znEnrV6yQXGD1E9Gm9WCTV8v7Ry7w",
                  "short": "Gh91dB...Ry7w",
                  "pct": 2.45,
                  "fundedBy": "AJRdsedvs77BGsoZHmvXGmd54s2c61SXZdD4yuHQf8KL",
                  "fundedByTx": "4LxhTSXSFafiDeQo2NHaVumhk7iFXEUfG7QT8qCKtvffatcS18km3tUH6Qnv1M5oZ9KGCgbAXi2Xom3KVpcpdWfa",
                  "label": null
                }
              ]
            },
            {
              "actorId": "ACTOR-3",
              "walletCount": 2,
              "combinedPct": 4.67,
              "edgeTypes": [
                "shared-funder",
                "creator-funded-holder"
              ],
              "slotSpan": null,
              "funders": [
                "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL"
              ],
              "wallets": [
                {
                  "wallet": "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr",
                  "short": "9Lg1GC...9Uyr",
                  "pct": 2.38,
                  "fundedBy": "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL",
                  "fundedByTx": "4i7WENUqMBnCFu5tMVH51jKk4eWFGmVQocio8ZDuTGBkNMgLrbZohpxtKWHXQschQZfknSvQGuNG9FzpQwPUasiU",
                  "label": null
                },
                {
                  "wallet": "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo",
                  "short": "CW2NV3...KiPo",
                  "pct": 2.29,
                  "fundedBy": "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL",
                  "fundedByTx": "4GD3bwFHgmNjVsarEkx7sGCsj4GsQB6jSYFkdgcttC6xSfuXMzNh6WEsNBeHJ9yp4Joqj1hFhMZ57d6ipTawYcdT",
                  "label": null
                }
              ]
            }
          ],
          "edges": [
            {
              "from": "22kMqDHeUKW9wfKtY3KZUa2H49eZggYyvEiXRHJtprd1",
              "to": "Awyx6XpCUgasYLryMCv9Z9eBBd1KDWJLoxFdLKz1RDPB",
              "type": "shared-funder"
            },
            {
              "from": "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr",
              "to": "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo",
              "type": "shared-funder"
            },
            {
              "from": "22kMqDHeUKW9wfKtY3KZUa2H49eZggYyvEiXRHJtprd1",
              "to": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
              "type": "direct-funder-holder"
            },
            {
              "from": "AJRdsedvs77BGsoZHmvXGmd54s2c61SXZdD4yuHQf8KL",
              "to": "Gh91dBAdi1uKDn5znEnrV6yQXGD1E9Gm9WCTV8v7Ry7w",
              "type": "direct-funder-holder"
            },
            {
              "from": "Awyx6XpCUgasYLryMCv9Z9eBBd1KDWJLoxFdLKz1RDPB",
              "to": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
              "type": "direct-funder-holder"
            },
            {
              "from": "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr",
              "to": "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo",
              "type": "creator-funded-holder"
            }
          ],
          "nodes": [
            {
              "wallet": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
              "short": "F34LNY...vQDm",
              "pct": 4.11,
              "fundedBy": "9bc61xemFMSZBsQZp59zQppw3sGXrPhRkxrdVBtip6om",
              "fundedByTx": "2AimYU1cPzeu8NL34Y3kMzGArYhwpeZMJpveVuCXvRAxKdhUMz6hSFJUF7dGCLqQjdZHXxnUfjNrDEqBwatTfHTw",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "FNE6wTNwUN9VhTQpY2xiVnckMBNXw3roGPfJQvPGM1ry",
              "short": "FNE6wT...M1ry",
              "pct": 3.87,
              "fundedBy": "BV3HFQnAjP7LU3PQeJGwYc9wgzSzpCFU8NYaeAvLoJYw",
              "fundedByTx": "4MjYuPogbjgyX9q5BRXHhN2kpr6E1mqjppq6kdxuESgF66uQX7zy6P5w5uENKUwoExaCvA9xNMmUx82Ffoh2yyyp",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "CKLZpGATuP5zeg3rwrvzD5Fm7ankitU9o3YvqgPiQH4m",
              "short": "CKLZpG...QH4m",
              "pct": 3.01,
              "fundedBy": "E7gEhxV79qWUdhrdApWKfpJq1RRWknhxzVnR9WyG18Ep",
              "fundedByTx": "37yaPVfhRnxkKZ9tcXzA7XhoWWtknJLjwHLjTppwPSLKFn3mR2HZW3iwYYehD7GJ5w1QABemtT37MpTgGsXZ5rHa",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "AJRdsedvs77BGsoZHmvXGmd54s2c61SXZdD4yuHQf8KL",
              "short": "AJRdse...f8KL",
              "pct": 2.85,
              "fundedBy": null,
              "fundedByTx": "5W8n7fjLxiwYyDdj8ESY9btWCmVbjRzaFoxPxD45TvKoW4uUHfSzZdkhwGvKoPynkktei62AJMM4Wmy1fXsgH5SW",
              "ignoredFunder": "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
              "ignoredFunderLabel": "Binance 2",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "22kMqDHeUKW9wfKtY3KZUa2H49eZggYyvEiXRHJtprd1",
              "short": "22kMqD...prd1",
              "pct": 2.79,
              "fundedBy": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
              "fundedByTx": "5vt5NfjKxN1dPvr7NpfwHQaYqw8JJJdFHuJApQ1fDqqnXZtTFuiWiC3KVAWvTVQBF3NdFLJcRTXYR88WFMVk7xhM",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "Gh91dBAdi1uKDn5znEnrV6yQXGD1E9Gm9WCTV8v7Ry7w",
              "short": "Gh91dB...Ry7w",
              "pct": 2.45,
              "fundedBy": "AJRdsedvs77BGsoZHmvXGmd54s2c61SXZdD4yuHQf8KL",
              "fundedByTx": "4LxhTSXSFafiDeQo2NHaVumhk7iFXEUfG7QT8qCKtvffatcS18km3tUH6Qnv1M5oZ9KGCgbAXi2Xom3KVpcpdWfa",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "9Lg1GCWrrGCnPNkdcYX1jvhKajFko2u1S4S6ViXw9Uyr",
              "short": "9Lg1GC...9Uyr",
              "pct": 2.38,
              "fundedBy": "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL",
              "fundedByTx": "4i7WENUqMBnCFu5tMVH51jKk4eWFGmVQocio8ZDuTGBkNMgLrbZohpxtKWHXQschQZfknSvQGuNG9FzpQwPUasiU",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "Awyx6XpCUgasYLryMCv9Z9eBBd1KDWJLoxFdLKz1RDPB",
              "short": "Awyx6X...RDPB",
              "pct": 2.29,
              "fundedBy": "F34LNYMM7cwyNRSSwrEQmYXystB2p1dRETDGJLJFvQDm",
              "fundedByTx": "4J2A1M97RYrnhwGhqCb6He3PhzFCGzL82LbUZte5oyCmfYvrj1aqocwMi5RwSkTx1sctQFQRFB4oEqXtuhohS2fa",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "CW2NV3EVrRHZPADmBYVmF2PEKQAa5CDgM1NLEfR3KiPo",
              "short": "CW2NV3...KiPo",
              "pct": 2.29,
              "fundedBy": "9VseZ8Q3VsDtVAywLZENoZ1HHpZKbBFWpo29pUHH13tL",
              "fundedByTx": "4GD3bwFHgmNjVsarEkx7sGCsj4GsQB6jSYFkdgcttC6xSfuXMzNh6WEsNBeHJ9yp4Joqj1hFhMZ57d6ipTawYcdT",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "1D",
          "holdersStart": null,
          "holdersEnd": null,
          "holdersChangePct": null,
          "supplyChangePct": null,
          "priceDrawdownPct": -31.329169355830523,
          "historyDaysCount": 0,
          "candleCount": 121,
          "historySeries": [],
          "priceSeries": [
            {
              "time": 202612222000,
              "open": 0.000016371938,
              "high": 0.000018062614,
              "low": 0.000016326683,
              "close": 0.00001784682,
              "volume": 198.96211470802203
            },
            {
              "time": 202612222100,
              "open": 0.00001784682,
              "high": 0.000019925215,
              "low": 0.00001784682,
              "close": 0.000019708015,
              "volume": 193.10129608980117
            },
            {
              "time": 202612222200,
              "open": 0.000019708015,
              "high": 0.000020676953,
              "low": 0.000019708015,
              "close": 0.000020676953,
              "volume": 24.51634961181146
            },
            {
              "time": 202612222300,
              "open": 0.000020676953,
              "high": 0.000020676953,
              "low": 0.000018893012,
              "close": 0.000018893012,
              "volume": 60.40122442411621
            },
            {
              "time": 202612230000,
              "open": 0.000018893012,
              "high": 0.000019586494,
              "low": 0.0000147530955,
              "close": 0.000018573763,
              "volume": 1801.9271904410061
            },
            {
              "time": 202612230100,
              "open": 0.000018573763,
              "high": 0.000021910477,
              "low": 0.000018573763,
              "close": 0.000021910477,
              "volume": 617.2915817002784
            },
            {
              "time": 202612230200,
              "open": 0.000021910477,
              "high": 0.000021910477,
              "low": 0.000019656287,
              "close": 0.000019656287,
              "volume": 122.16978889839447
            },
            {
              "time": 202612230300,
              "open": 0.000019656287,
              "high": 0.000020886344,
              "low": 0.000019656287,
              "close": 0.000019880636,
              "volume": 110.0707428253927
            },
            {
              "time": 202612230400,
              "open": 0.000019880636,
              "high": 0.00001993882,
              "low": 0.000019880636,
              "close": 0.00001993882,
              "volume": 13.637847296753307
            },
            {
              "time": 202612230500,
              "open": 0.00001993882,
              "high": 0.000024728322,
              "low": 0.00001993882,
              "close": 0.000024728322,
              "volume": 647.3631398132477
            },
            {
              "time": 202612230600,
              "open": 0.000024728322,
              "high": 0.00002482097,
              "low": 0.000024728322,
              "close": 0.00002482097,
              "volume": 3.568788221829923
            },
            {
              "time": 202612230700,
              "open": 0.00002482097,
              "high": 0.00002484763,
              "low": 0.000023460108,
              "close": 0.000023731523,
              "volume": 58.27069503567888
            },
            {
              "time": 202612230800,
              "open": 0.000023731523,
              "high": 0.000026473432,
              "low": 0.000017959059,
              "close": 0.000017959059,
              "volume": 1487.28327975302
            },
            {
              "time": 202612230900,
              "open": 0.000017959059,
              "high": 0.00002169061,
              "low": 0.000017959059,
              "close": 0.000020432672,
              "volume": 356.4700435237347
            },
            {
              "time": 202612231000,
              "open": 0.000020432672,
              "high": 0.000023744775,
              "low": 0.000020055328,
              "close": 0.000022004731,
              "volume": 443.35859704375804
            },
            {
              "time": 202612231100,
              "open": 0.000022004731,
              "high": 0.000024706693,
              "low": 0.00002178012,
              "close": 0.00002374215,
              "volume": 360.4214703177701
            },
            {
              "time": 202612231200,
              "open": 0.00002374215,
              "high": 0.000027782413,
              "low": 0.000022476557,
              "close": 0.000025987012,
              "volume": 532.8421249526922
            },
            {
              "time": 202612231300,
              "open": 0.000025987012,
              "high": 0.000025987012,
              "low": 0.00002232978,
              "close": 0.00002232978,
              "volume": 490.8743778226322
            },
            {
              "time": 202612231400,
              "open": 0.00002232978,
              "high": 0.00002357835,
              "low": 0.000017553912,
              "close": 0.000017553912,
              "volume": 471.0111692841074
            },
            {
              "time": 202612231500,
              "open": 0.000017553912,
              "high": 0.00001897173,
              "low": 0.000014077108,
              "close": 0.000015293277,
              "volume": 561.5724463755244
            },
            {
              "time": 202612231600,
              "open": 0.000015293277,
              "high": 0.000015534364,
              "low": 0.000015293277,
              "close": 0.000015534364,
              "volume": 19.854344588258073
            },
            {
              "time": 202612231700,
              "open": 0.000015534364,
              "high": 0.000016211625,
              "low": 0.0000148806175,
              "close": 0.000016211625,
              "volume": 132.07313793846623
            },
            {
              "time": 202612231800,
              "open": 0.000016211625,
              "high": 0.000018742829,
              "low": 0.000016211625,
              "close": 0.000018742829,
              "volume": 297.11334944168453
            },
            {
              "time": 202612231900,
              "open": 0.000018742829,
              "high": 0.000019144973,
              "low": 0.000017976325,
              "close": 0.000017976325,
              "volume": 120.72820487473012
            },
            {
              "time": 202612232100,
              "open": 0.000017976325,
              "high": 0.000018924387,
              "low": 0.000017976325,
              "close": 0.000018924387,
              "volume": 27.389857936202787
            },
            {
              "time": 202612232200,
              "open": 0.000018924387,
              "high": 0.000019397108,
              "low": 0.000018110652,
              "close": 0.000018705228,
              "volume": 148.43300275239582
            },
            {
              "time": 202612240000,
              "open": 0.000018705228,
              "high": 0.000018705228,
              "low": 0.00001724688,
              "close": 0.00001724688,
              "volume": 9.577760355627117
            },
            {
              "time": 202612240400,
              "open": 0.00001724688,
              "high": 0.000017260487,
              "low": 0.000017161407,
              "close": 0.000017260487,
              "volume": 3.9549657914213157
            },
            {
              "time": 202612240500,
              "open": 0.000017260487,
              "high": 0.000024704097,
              "low": 0.000017260487,
              "close": 0.000023315193,
              "volume": 1177.5634200501804
            },
            {
              "time": 202612240600,
              "open": 0.000023315193,
              "high": 0.000023315193,
              "low": 0.000017845497,
              "close": 0.000017845497,
              "volume": 558.54746383962
            }
          ]
        },
        "snapshotSha256": "85ff62c5d04b65baabc1e12ecf135dcc29023016606009d931473a210e5c6301"
      },
      "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo": {
        "key": "BERN",
        "mint": "CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo",
        "symbol": "BERN",
        "name": "BonkEarn",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/token/historical-data",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 49,
        "riskTier": "ELEVATED",
        "signalsCompleted": 15,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "CABAL_ALERT",
          "headline": "CREATOR-LINKED CABAL: deployer 7MyTjm...RDzD linked to 3 EOA holder(s) (1 directly funded + 2 via shared private funder) (8.53% combined supply)",
          "hasTelemetry": true,
          "analyzedWalletCount": 9,
          "effectiveActorCount": 6,
          "atMostEffectiveActors": 6,
          "collapseRatio": 0.33,
          "rawHhi": 104,
          "effectiveHhi": 184,
          "hhiDelta": 80,
          "walletsWithFunder": 7,
          "walletsWithTiming": 0,
          "walletsWithPublicFunder": 2,
          "excludedPublicFunders": [
            {
              "funder": "AobVSwdW9BbpMdJvTqeCN4hPAmh4rHm7vwLnQ5ATSyrS",
              "label": "Crypto.com Hot Wallet 2",
              "walletCount": 1
            },
            {
              "funder": "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
              "label": "Gate Hot Wallet (u6PJ8)",
              "walletCount": 1
            }
          ],
          "creatorLink": {
            "creator": "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD",
            "creatorShort": "7MyTjm...RDzD",
            "createTx": "5HcvWUSzGHUmn8hsUPFdGEphGpRpTk6YrUxbRs1fZmvfyadCYeQGcw6EGHHwTanZK5hgewQ1AKua8wNM9bNiiu1R",
            "createdTime": 1685437584,
            "accountLabel": null,
            "accountTags": [],
            "isSerialCreator": false,
            "isRegulatedIssuer": false,
            "activeAgeDays": 1305,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
            "creatorFundedByTx": "qyVuko6nx4w9HxqRWEsHb61n8pu5Ls9Xfn3gHZiGLDrrQpXvs6puBiRsjoUc5jFYjBEciy5jHtrddfqSgxn2j7n",
            "creatorIgnoredPublicFunder": null,
            "creatorIgnoredPublicFunderLabel": null,
            "creatorInTopHolders": false,
            "creatorHoldingPct": 0,
            "creatorFundedPdas": [],
            "directFundedHolders": [
              {
                "wallet": "2bQmqJ9CE3ubLKm1EHx6Mcv8wSMUTVuJBUiGg9G8qX6L",
                "short": "2bQmqJ...qX6L",
                "pct": 1.96,
                "fundedByTx": "N5t9D9sA6DSK7WjeyiaGBAQCbqTCEEVceEFJrN5FUcq42QEPjgkKZJr3uBd7HbmphS3urbCnxohWHa4FhkNSQMi"
              }
            ],
            "sharedFunderHolders": [
              {
                "wallet": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
                "short": "AZRMSX...t1E2",
                "pct": 3.43,
                "role": "creator-funder-holder",
                "fundedBy": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
                "fundedByTx": "qyVuko6nx4w9HxqRWEsHb61n8pu5Ls9Xfn3gHZiGLDrrQpXvs6puBiRsjoUc5jFYjBEciy5jHtrddfqSgxn2j7n"
              },
              {
                "wallet": "D1WNEVJPq3DB73MJ7ZmdruCyEHVgkMHJFjpNMhZhUJTR",
                "short": "D1WNEV...UJTR",
                "pct": 3.14,
                "role": "shared-funder-sibling",
                "fundedBy": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
                "fundedByTx": "5JmUZSy328gz2rt872vvurNnRrgqTGnLuk9FyWQBU8FJuFvFypxGALfz45WPvJmuDAztKTpKnmM8pVAj1ynr6vGt"
              }
            ],
            "linkedHolderCount": 3,
            "linkedPct": 8.53,
            "detected": true,
            "severity": "CRITICAL",
            "proofTxs": [
              "5HcvWUSzGHUmn8hsUPFdGEphGpRpTk6YrUxbRs1fZmvfyadCYeQGcw6EGHHwTanZK5hgewQ1AKua8wNM9bNiiu1R",
              "qyVuko6nx4w9HxqRWEsHb61n8pu5Ls9Xfn3gHZiGLDrrQpXvs6puBiRsjoUc5jFYjBEciy5jHtrddfqSgxn2j7n",
              "N5t9D9sA6DSK7WjeyiaGBAQCbqTCEEVceEFJrN5FUcq42QEPjgkKZJr3uBd7HbmphS3urbCnxohWHa4FhkNSQMi",
              "5JmUZSy328gz2rt872vvurNnRrgqTGnLuk9FyWQBU8FJuFvFypxGALfz45WPvJmuDAztKTpKnmM8pVAj1ynr6vGt"
            ]
          },
          "clusters": [
            {
              "actorId": "ACTOR-1",
              "walletCount": 3,
              "combinedPct": 8.53,
              "edgeTypes": [
                "direct-funder-holder",
                "creator-funded-holder"
              ],
              "slotSpan": null,
              "funders": [
                "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
                "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD"
              ],
              "wallets": [
                {
                  "wallet": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
                  "short": "AZRMSX...t1E2",
                  "pct": 3.43,
                  "fundedBy": null,
                  "fundedByTx": "4qVPLdw7SSN6jbg94dTQJKgLaPkaRvnf8y7yPQ6jr5cmYoZG828341BxUrXENPxGwXfVDYmobsDWZuh4HVrjoh9i",
                  "label": null
                },
                {
                  "wallet": "D1WNEVJPq3DB73MJ7ZmdruCyEHVgkMHJFjpNMhZhUJTR",
                  "short": "D1WNEV...UJTR",
                  "pct": 3.14,
                  "fundedBy": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
                  "fundedByTx": "5JmUZSy328gz2rt872vvurNnRrgqTGnLuk9FyWQBU8FJuFvFypxGALfz45WPvJmuDAztKTpKnmM8pVAj1ynr6vGt",
                  "label": null
                },
                {
                  "wallet": "2bQmqJ9CE3ubLKm1EHx6Mcv8wSMUTVuJBUiGg9G8qX6L",
                  "short": "2bQmqJ...qX6L",
                  "pct": 1.96,
                  "fundedBy": "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD",
                  "fundedByTx": "N5t9D9sA6DSK7WjeyiaGBAQCbqTCEEVceEFJrN5FUcq42QEPjgkKZJr3uBd7HbmphS3urbCnxohWHa4FhkNSQMi",
                  "label": null
                }
              ]
            },
            {
              "actorId": "ACTOR-2",
              "walletCount": 2,
              "combinedPct": 8.14,
              "edgeTypes": [
                "shared-funder"
              ],
              "slotSpan": null,
              "funders": [
                "8Czzjeh2igeE7gSsbuuXVZUmZZ42yZTCNUZoZcCGRKdr"
              ],
              "wallets": [
                {
                  "wallet": "8wUEF4ewdQfhZRFY1D4e4MhdMcaHHNhA2Yt8cFxJYhYa",
                  "short": "8wUEF4...YhYa",
                  "pct": 4.24,
                  "fundedBy": "8Czzjeh2igeE7gSsbuuXVZUmZZ42yZTCNUZoZcCGRKdr",
                  "fundedByTx": "5auHEBRk17cX9VKCW19LNhn2FZjnngqyHymJvFjtrfuwmJREmwGCmdKMNcsEF3fHxCZ2axJEKdz9RsVNuJvhtWmf",
                  "label": null
                },
                {
                  "wallet": "FJLTsxv8PrkwLboZv3PxneDcEzyhqYkcd6w2SyWAgofV",
                  "short": "FJLTsx...gofV",
                  "pct": 3.9,
                  "fundedBy": "8Czzjeh2igeE7gSsbuuXVZUmZZ42yZTCNUZoZcCGRKdr",
                  "fundedByTx": "htM4VsaRFdmrnYr8fvdbp8YG6qZZW6ZWZoFA6zFRDQpbHj2LbEeoyBRWycxv9q1NMozyofsftoJRkPLFDAgw73w",
                  "label": null
                }
              ]
            }
          ],
          "edges": [
            {
              "from": "8wUEF4ewdQfhZRFY1D4e4MhdMcaHHNhA2Yt8cFxJYhYa",
              "to": "FJLTsxv8PrkwLboZv3PxneDcEzyhqYkcd6w2SyWAgofV",
              "type": "shared-funder"
            },
            {
              "from": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
              "to": "D1WNEVJPq3DB73MJ7ZmdruCyEHVgkMHJFjpNMhZhUJTR",
              "type": "direct-funder-holder"
            },
            {
              "from": "2bQmqJ9CE3ubLKm1EHx6Mcv8wSMUTVuJBUiGg9G8qX6L",
              "to": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
              "type": "creator-funded-holder"
            },
            {
              "from": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
              "to": "D1WNEVJPq3DB73MJ7ZmdruCyEHVgkMHJFjpNMhZhUJTR",
              "type": "creator-funded-holder"
            }
          ],
          "nodes": [
            {
              "wallet": "9AhKqLR67hwapvG8SA2JFXaCshXc9nALJjpKaHZrsbkw",
              "short": "9AhKqL...sbkw",
              "pct": 6.23,
              "fundedBy": null,
              "fundedByTx": "47Ack83PRWrvjH7UBVph232me9p9vTPupDEivyW4UrBwwUtF8hUYhCCzBka4PeaLnvVtxQgDfvGg5rgUv54u5t83",
              "ignoredFunder": "AobVSwdW9BbpMdJvTqeCN4hPAmh4rHm7vwLnQ5ATSyrS",
              "ignoredFunderLabel": "Crypto.com Hot Wallet 2",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "8wUEF4ewdQfhZRFY1D4e4MhdMcaHHNhA2Yt8cFxJYhYa",
              "short": "8wUEF4...YhYa",
              "pct": 4.24,
              "fundedBy": "8Czzjeh2igeE7gSsbuuXVZUmZZ42yZTCNUZoZcCGRKdr",
              "fundedByTx": "5auHEBRk17cX9VKCW19LNhn2FZjnngqyHymJvFjtrfuwmJREmwGCmdKMNcsEF3fHxCZ2axJEKdz9RsVNuJvhtWmf",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "FJLTsxv8PrkwLboZv3PxneDcEzyhqYkcd6w2SyWAgofV",
              "short": "FJLTsx...gofV",
              "pct": 3.9,
              "fundedBy": "8Czzjeh2igeE7gSsbuuXVZUmZZ42yZTCNUZoZcCGRKdr",
              "fundedByTx": "htM4VsaRFdmrnYr8fvdbp8YG6qZZW6ZWZoFA6zFRDQpbHj2LbEeoyBRWycxv9q1NMozyofsftoJRkPLFDAgw73w",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
              "short": "AZRMSX...t1E2",
              "pct": 3.43,
              "fundedBy": null,
              "fundedByTx": "4qVPLdw7SSN6jbg94dTQJKgLaPkaRvnf8y7yPQ6jr5cmYoZG828341BxUrXENPxGwXfVDYmobsDWZuh4HVrjoh9i",
              "ignoredFunder": "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
              "ignoredFunderLabel": "Gate Hot Wallet (u6PJ8)",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "D1WNEVJPq3DB73MJ7ZmdruCyEHVgkMHJFjpNMhZhUJTR",
              "short": "D1WNEV...UJTR",
              "pct": 3.14,
              "fundedBy": "AZRMSXfBrGwpWHLC2ZPnbs4YdGD5ezvS1eAyDyRWt1E2",
              "fundedByTx": "5JmUZSy328gz2rt872vvurNnRrgqTGnLuk9FyWQBU8FJuFvFypxGALfz45WPvJmuDAztKTpKnmM8pVAj1ynr6vGt",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "2bQmqJ9CE3ubLKm1EHx6Mcv8wSMUTVuJBUiGg9G8qX6L",
              "short": "2bQmqJ...qX6L",
              "pct": 1.96,
              "fundedBy": "7MyTjmRygJoCuDBUtAuSugiYZFULD2SWaoUTmtjtRDzD",
              "fundedByTx": "N5t9D9sA6DSK7WjeyiaGBAQCbqTCEEVceEFJrN5FUcq42QEPjgkKZJr3uBd7HbmphS3urbCnxohWHa4FhkNSQMi",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "7cUR5VSsKffPEyrh4SsRoZRWRmwseepcpqZf9ZvZdVTA",
              "short": "7cUR5V...dVTA",
              "pct": 1.85,
              "fundedBy": "DDdxcAmfFWLs79vYC1WUuwBVM1XUfxmAgbYgccL5bgZg",
              "fundedByTx": "5wRcET7H2R9sdyZG4xahuUSuwLeDTVM4hxsgN1UUzKTAn7DQ4ZiyGMw23vWAysb2shF3pJ3P3K1Dubd9LpVfqSXJ",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "BJHmPNWypFajUSiYUoAySc83aAUbJRrJQUFcqiXk2kbc",
              "short": "BJHmPN...2kbc",
              "pct": 1.36,
              "fundedBy": "GYSiEVmKWTtZ8LPj2d5Kcc9pi8GP8MVFs63rYCXNWMsb",
              "fundedByTx": "5iQEHUvLBjN4ov3hkNBABjnjdUWPYCqAb8rJbkVLZqh9U6Z4QU8QuPXgN6TP5WVqSv52iRbyEpqthoF8tyL8QABP",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "B4FbM6p5N2UmijMjuFZsAGAYspQn1u8zddeddumzgRyy",
              "short": "B4FbM6...gRyy",
              "pct": 1.06,
              "fundedBy": "4PktsUAYMGsu5hC7PmAnKgBsf8ZUeysu52SL3ZnBKW91",
              "fundedByTx": "52svULRX8UWWtyoSiLvt48tGN4TGJm9uRW4C3zCbczpk6q7cP8C9pScrxnk53C8pqxjagevyGgnC4JxLxoGBVYFZ",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "30D",
          "holdersStart": 58171,
          "holdersEnd": 58042,
          "holdersChangePct": -0.22175998349693143,
          "supplyChangePct": -0.029195625790846592,
          "priceDrawdownPct": -65.31383961452065,
          "historyDaysCount": 29,
          "candleCount": 297,
          "historySeries": [
            {
              "date": "20261125",
              "holders": 58171,
              "supply": 943035188.77218,
              "volumeUsd": 15.63579773902893
            },
            {
              "date": "20261126",
              "holders": 58166,
              "supply": 943035185.06334,
              "volumeUsd": 11.81639850139618
            },
            {
              "date": "20261127",
              "holders": 58165,
              "supply": 943035185.06332,
              "volumeUsd": 86.13060808181763
            },
            {
              "date": "20261128",
              "holders": 58164,
              "supply": 943035177.03231,
              "volumeUsd": 48.710519790649414
            },
            {
              "date": "20261129",
              "holders": 58163,
              "supply": 943035174.9996,
              "volumeUsd": 342.3949432373047
            },
            {
              "date": "20261130",
              "holders": 58161,
              "supply": 943035174.99902,
              "volumeUsd": 188.26726531982422
            },
            {
              "date": "20261201",
              "holders": 58158,
              "supply": 943035164.62762,
              "volumeUsd": 267.74617099761963
            },
            {
              "date": "20261202",
              "holders": 58156,
              "supply": 943035040.65413,
              "volumeUsd": 2174.8709716796875
            },
            {
              "date": "20261203",
              "holders": 58149,
              "supply": 943034930.64124,
              "volumeUsd": 208.62437438964844
            },
            {
              "date": "20261204",
              "holders": 58144,
              "supply": 943034930.64124,
              "volumeUsd": 161.99495315551758
            },
            {
              "date": "20261205",
              "holders": 58141,
              "supply": 943034930.32692,
              "volumeUsd": 371.57186365127563
            },
            {
              "date": "20261206",
              "holders": 58136,
              "supply": 943034930.32576,
              "volumeUsd": 53.875911712646484
            },
            {
              "date": "20261207",
              "holders": 58132,
              "supply": 943034930.31377,
              "volumeUsd": 607.4697265625
            },
            {
              "date": "20261208",
              "holders": 58123,
              "supply": 942881145.01723,
              "volumeUsd": 100.5937442779541
            },
            {
              "date": "20261209",
              "holders": 58117,
              "supply": 942871270.93943,
              "volumeUsd": 199.63007354736328
            },
            {
              "date": "20261210",
              "holders": 58114,
              "supply": 942871270.93934,
              "volumeUsd": 78.30623626708984
            },
            {
              "date": "20261211",
              "holders": 58111,
              "supply": 942871270.93923,
              "volumeUsd": 22.040530920028687
            },
            {
              "date": "20261212",
              "holders": 58107,
              "supply": 942871270.93919,
              "volumeUsd": 56.39156436920166
            },
            {
              "date": "20261213",
              "holders": 58105,
              "supply": 942871259.71028,
              "volumeUsd": 248.01898193359375
            },
            {
              "date": "20261214",
              "holders": 58094,
              "supply": 942871259.70987,
              "volumeUsd": 719.9493680000305
            },
            {
              "date": "20261215",
              "holders": 58089,
              "supply": 942871259.49213,
              "volumeUsd": 45.31385558843613
            },
            {
              "date": "20261216",
              "holders": 58065,
              "supply": 942832827.68226,
              "volumeUsd": 46.28963851928711
            },
            {
              "date": "20261217",
              "holders": 58060,
              "supply": 942832827.68213,
              "volumeUsd": 682.7519092559814
            },
            {
              "date": "20261218",
              "holders": 58062,
              "supply": 942832827.68189,
              "volumeUsd": 321.8130798339844
            },
            {
              "date": "20261219",
              "holders": 58059,
              "supply": 942832826.67087,
              "volumeUsd": 34.099531173706055
            },
            {
              "date": "20261220",
              "holders": 58054,
              "supply": 942832826.67075,
              "volumeUsd": 9.794554054737091
            },
            {
              "date": "20261221",
              "holders": 58054,
              "supply": 942832826.67075,
              "volumeUsd": 465.51199531555176
            },
            {
              "date": "20261222",
              "holders": 58045,
              "supply": 942787515.82486,
              "volumeUsd": 52.39586639404297
            },
            {
              "date": "20261223",
              "holders": 58042,
              "supply": 942759863.74739,
              "volumeUsd": 97.22834777832031
            }
          ],
          "priceSeries": [
            {
              "time": 202611250000,
              "open": 0.000818267,
              "high": 0.000818267,
              "low": 0.0007652129,
              "close": 0.0007794088,
              "volume": 15.625584683027743
            },
            {
              "time": 202611260000,
              "open": 0.0007794088,
              "high": 0.00085640914,
              "low": 0.0007794088,
              "close": 0.0007885735,
              "volume": 11.809493331320766
            },
            {
              "time": 202611270000,
              "open": 0.0007885735,
              "high": 0.0008790744,
              "low": 0.0007885735,
              "close": 0.000794406,
              "volume": 85.81261120799952
            },
            {
              "time": 202611280000,
              "open": 0.000794406,
              "high": 0.0008576105,
              "low": 0.0007812885,
              "close": 0.0007812885,
              "volume": 48.73456934032912
            },
            {
              "time": 202611290000,
              "open": 0.0007812885,
              "high": 0.0008666201,
              "low": 0.0007520378,
              "close": 0.0007915266,
              "volume": 342.4418556094414
            },
            {
              "time": 202611300000,
              "open": 0.0007915266,
              "high": 0.0008575774,
              "low": 0.00077972555,
              "close": 0.00080429757,
              "volume": 188.23856909845654
            },
            {
              "time": 202612010000,
              "open": 0.00080429757,
              "high": 0.00086402503,
              "low": 0.00068246055,
              "close": 0.00080283347,
              "volume": 268.0349421592984
            },
            {
              "time": 202612020000,
              "open": 0.00080283347,
              "high": 0.0008735842,
              "low": 0.0007808435,
              "close": 0.0007808435,
              "volume": 2066.6707112340837
            },
            {
              "time": 202612030000,
              "open": 0.0007808435,
              "high": 0.00084599276,
              "low": 0.00071704,
              "close": 0.00074264867,
              "volume": 208.61741492558477
            },
            {
              "time": 202612040000,
              "open": 0.00074264867,
              "high": 0.00081205135,
              "low": 0.000623657,
              "close": 0.00068089337,
              "volume": 158.4503381786443
            },
            {
              "time": 202612050000,
              "open": 0.00068089337,
              "high": 0.0006923209,
              "low": 0.00060150796,
              "close": 0.00066418806,
              "volume": 371.4666351140245
            },
            {
              "time": 202612060000,
              "open": 0.00066418806,
              "high": 0.0007333186,
              "low": 0.00064967654,
              "close": 0.0006758421,
              "volume": 53.93810993196958
            },
            {
              "time": 202612070000,
              "open": 0.0006758421,
              "high": 0.00072678237,
              "low": 0.000641234,
              "close": 0.0006469148,
              "volume": 604.4406595162076
            },
            {
              "time": 202612080000,
              "open": 0.0006469148,
              "high": 0.0007060097,
              "low": 0.0006386269,
              "close": 0.0006803862,
              "volume": 100.57985417001322
            },
            {
              "time": 202612090000,
              "open": 0.0006803862,
              "high": 0.0007324152,
              "low": 0.0006436138,
              "close": 0.0007247882,
              "volume": 198.79342454124753
            },
            {
              "time": 202612100000,
              "open": 0.0007247882,
              "high": 0.000733588,
              "low": 0.0006429328,
              "close": 0.0006429328,
              "volume": 78.24924017760728
            },
            {
              "time": 202612110000,
              "open": 0.0006429328,
              "high": 0.0006781507,
              "low": 0.0006429328,
              "close": 0.00067393505,
              "volume": 22.031294696198152
            },
            {
              "time": 202612120000,
              "open": 0.00067393505,
              "high": 0.00068323023,
              "low": 0.0006246977,
              "close": 0.0006292807,
              "volume": 56.355311316599916
            },
            {
              "time": 202612130000,
              "open": 0.0006292807,
              "high": 0.0006852345,
              "low": 0.00060131215,
              "close": 0.00060131215,
              "volume": 249.0412600935778
            },
            {
              "time": 202612140000,
              "open": 0.00060131215,
              "high": 0.0006802033,
              "low": 0.00060131215,
              "close": 0.00063444383,
              "volume": 720.0067174700719
            },
            {
              "time": 202612150000,
              "open": 0.00063444383,
              "high": 0.0006550699,
              "low": 0.00063444383,
              "close": 0.0006437514,
              "volume": 45.315977569688286
            },
            {
              "time": 202612160000,
              "open": 0.0006437514,
              "high": 0.00064684893,
              "low": 0.00057147146,
              "close": 0.0006279462,
              "volume": 46.28705872572041
            },
            {
              "time": 202612170000,
              "open": 0.0006279462,
              "high": 0.0006756357,
              "low": 0.0006279462,
              "close": 0.00063064334,
              "volume": 682.9862210244721
            },
            {
              "time": 202612180000,
              "open": 0.00063064334,
              "high": 0.00066508946,
              "low": 0.0005946863,
              "close": 0.0006457675,
              "volume": 320.77744051418915
            },
            {
              "time": 202612190000,
              "open": 0.0006457675,
              "high": 0.0007036135,
              "low": 0.0006119468,
              "close": 0.0006523478,
              "volume": 34.386693379818055
            },
            {
              "time": 202612200000,
              "open": 0.0006523478,
              "high": 0.0007266575,
              "low": 0.000644298,
              "close": 0.00065210974,
              "volume": 9.790725198156082
            },
            {
              "time": 202612210000,
              "open": 0.00065210974,
              "high": 0.00069531903,
              "low": 0.00061938935,
              "close": 0.0006260755,
              "volume": 465.4417415985328
            },
            {
              "time": 202612220000,
              "open": 0.0006260755,
              "high": 0.00067177415,
              "low": 0.000608906,
              "close": 0.0006498971,
              "volume": 52.88905396811957
            },
            {
              "time": 202612230000,
              "open": 0.0006498971,
              "high": 0.00068074215,
              "low": 0.00061470654,
              "close": 0.0006312133,
              "volume": 97.03107184060853
            },
            {
              "time": 202612240000,
              "open": 0.0006312133,
              "high": 0.00069181394,
              "low": 0.0006312133,
              "close": 0.0006418948,
              "volume": 0.5588803296487779
            }
          ]
        },
        "snapshotSha256": "964bdbea8f1c168a3e053ed479197708b17ed9949c84b61333421558714192d4"
      },
      "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH": {
        "key": "USDG",
        "mint": "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
        "symbol": "USDG",
        "name": "Global Dollar",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/token/historical-data",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 44,
        "riskTier": "ELEVATED",
        "signalsCompleted": 15,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "INDEPENDENT_PASS",
          "headline": "5 top wallets inspected (funder 2/5, CEX-filtered 2, timing 0/5): no shared-funder or <=30-slot co-buy links detected",
          "hasTelemetry": true,
          "analyzedWalletCount": 5,
          "effectiveActorCount": 5,
          "atMostEffectiveActors": 5,
          "collapseRatio": 0,
          "rawHhi": 743,
          "effectiveHhi": 743,
          "hhiDelta": 0,
          "walletsWithFunder": 2,
          "walletsWithTiming": 0,
          "walletsWithPublicFunder": 2,
          "excludedPublicFunders": [
            {
              "funder": "4xLpwxgYuPwPvtQjE94RLS4WZ4aD8NJYYKr2AJk99Qdg",
              "label": "Robinhood Hot Wallet (4xLpw)",
              "walletCount": 1
            },
            {
              "funder": "6LY1JzAFVZsP2a2xKrtU6znQMQ5h4i7tocWdgrkZzkzF",
              "label": "Kraken Hot Wallet (6LY1J)",
              "walletCount": 1
            }
          ],
          "creatorLink": {
            "creator": "Ad5YH3AoPHXeHxxWt5uFTZHw9HFGKV9wDfQCV19wN4dH",
            "creatorShort": "Ad5YH3...N4dH",
            "createTx": "c7gtrRpHxg9nvMF6HQ7EyRnJHjoqYtZNLpekDJHu4QYPttBdWvY3NmUHSracJGL3XtDzEmu9T4YayzregkxYXdz",
            "createdTime": 1736188711,
            "accountLabel": null,
            "accountTags": [
              "token_creator"
            ],
            "isSerialCreator": false,
            "isRegulatedIssuer": true,
            "activeAgeDays": 718,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": null,
            "creatorFundedByTx": "2Cu4qFe61Yq2CySqgQxbGtCFEFpxSVehbh3nN1iebocvErDRpJ5MwQCnhkDEh4W1kyjGLozFTwRsusdhe3waSTMR",
            "creatorIgnoredPublicFunder": "fr6yQkDmWy6R6pecbUsxXaw6EvRJznZ2HsK5frQgud8",
            "creatorIgnoredPublicFunderLabel": "Paxos Hot Wallet (fr6yQ)",
            "creatorInTopHolders": false,
            "creatorHoldingPct": 0,
            "creatorFundedPdas": [],
            "directFundedHolders": [],
            "sharedFunderHolders": [],
            "linkedHolderCount": 0,
            "linkedPct": 0,
            "detected": false,
            "severity": "NONE",
            "proofTxs": [
              "c7gtrRpHxg9nvMF6HQ7EyRnJHjoqYtZNLpekDJHu4QYPttBdWvY3NmUHSracJGL3XtDzEmu9T4YayzregkxYXdz",
              "2Cu4qFe61Yq2CySqgQxbGtCFEFpxSVehbh3nN1iebocvErDRpJ5MwQCnhkDEh4W1kyjGLozFTwRsusdhe3waSTMR"
            ]
          },
          "clusters": [],
          "edges": [],
          "nodes": [
            {
              "wallet": "6427KSfRCUURDHsNir5GBJhdSYPLi1nfxAtTv4PVpJxF",
              "short": "6427KS...pJxF",
              "pct": 22.75,
              "fundedBy": null,
              "fundedByTx": "3ohqJUdxW9m7mf1pJn8ivXZT5rvhJ3Aykhejsnsxjayh5ox9m9GFieTqzpxsHe3SoE19gbrFr56k5BNcEfKUd4TZ",
              "ignoredFunder": "4xLpwxgYuPwPvtQjE94RLS4WZ4aD8NJYYKr2AJk99Qdg",
              "ignoredFunderLabel": "Robinhood Hot Wallet (4xLpw)",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "CNjSpQtg8qY6JDfPscbq5obbMgMG2NbumFQxEMESbp91",
              "short": "CNjSpQ...bp91",
              "pct": 12.07,
              "fundedBy": "4FbZPuzVQNy9rSXtxJf3eoMRtXCfU8By5DT8yB4tQMpU",
              "fundedByTx": "3nJpLk6DmyiA3SCL6iwm2qywCDtuMz1T76LernU3odXRY2GLbVWt9rXQ55gGKMm3zdTE8DdawsvNH7EsXfac5pC1",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "BUiDjJqdPHSzCneZdXRnM3HpZf59Q7f5qcuPk8UnBtaV",
              "short": "BUiDjJ...BtaV",
              "pct": 8.21,
              "fundedBy": null,
              "fundedByTx": "Vb43sZewzJbUHMUtp114eu74wcrQooRDrRXxWi7K8dbmbzdYPLRizgzEvMXYTCpZHNzSVc54f9wrpuzHht5nWty",
              "ignoredFunder": "6LY1JzAFVZsP2a2xKrtU6znQMQ5h4i7tocWdgrkZzkzF",
              "ignoredFunderLabel": "Kraken Hot Wallet (6LY1J)",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "8anxfyoftY9hPwxdvReet2beFS2HXjcXraPEamo4nGyB",
              "short": "8anxfy...nGyB",
              "pct": 3.09,
              "fundedBy": null,
              "fundedByTx": null,
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": false,
              "ownerType": "unverified-pda",
              "pdaKind": "signer-only",
              "label": null
            },
            {
              "wallet": "CGjS5HnfZcLZDA9ZU3TAqqgjt2xceE8Xr7PXoHmeGrdk",
              "short": "CGjS5H...Grdk",
              "pct": 1.65,
              "fundedBy": "9P4fsCbHUExAaS2qC8oVYqfg6Y9oWFcX7YpCw2tiaXiz",
              "fundedByTx": "3Bp4JtuFtCuq1Rhi5rxQfpm5VeecCmavT526CoAjm92eSQ4MnNtAFfiAzS2Lg8RYFG4v2EVZ3mzHqvXbjKFMRXCS",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "30D",
          "holdersStart": 29371,
          "holdersEnd": 32326,
          "holdersChangePct": 10.060944469034082,
          "supplyChangePct": -35.496204428146946,
          "priceDrawdownPct": -0.16386999926231866,
          "historyDaysCount": 29,
          "candleCount": 358,
          "historySeries": [
            {
              "date": "20261125",
              "holders": 29371,
              "supply": 466415491.965398,
              "volumeUsd": 68851656
            },
            {
              "date": "20261126",
              "holders": 29391,
              "supply": 374967819.644901,
              "volumeUsd": 12118309
            },
            {
              "date": "20261127",
              "holders": 29560,
              "supply": 384601431.812098,
              "volumeUsd": 18554523.5
            },
            {
              "date": "20261128",
              "holders": 29743,
              "supply": 383875496.564477,
              "volumeUsd": 6909616
            },
            {
              "date": "20261129",
              "holders": 30263,
              "supply": 383994529.638919,
              "volumeUsd": 11488381.5
            },
            {
              "date": "20261130",
              "holders": 30464,
              "supply": 378739021.134801,
              "volumeUsd": 27367392
            },
            {
              "date": "20261201",
              "holders": 30543,
              "supply": 367888212.082901,
              "volumeUsd": 18628981
            },
            {
              "date": "20261202",
              "holders": 30626,
              "supply": 408204999.342182,
              "volumeUsd": 22960908
            },
            {
              "date": "20261203",
              "holders": 30716,
              "supply": 353222850.752791,
              "volumeUsd": 95494412
            },
            {
              "date": "20261204",
              "holders": 30925,
              "supply": 353929526.573487,
              "volumeUsd": 61633026
            },
            {
              "date": "20261205",
              "holders": 30889,
              "supply": 362792607.070004,
              "volumeUsd": 136985224
            },
            {
              "date": "20261206",
              "holders": 30874,
              "supply": 362732334.586259,
              "volumeUsd": 17021841.5
            },
            {
              "date": "20261207",
              "holders": 30961,
              "supply": 357296848.559517,
              "volumeUsd": 23134928
            },
            {
              "date": "20261208",
              "holders": 31004,
              "supply": 358299254.097281,
              "volumeUsd": 15325867.5
            },
            {
              "date": "20261209",
              "holders": 31048,
              "supply": 353708747.99077,
              "volumeUsd": 22100508
            },
            {
              "date": "20261210",
              "holders": 31110,
              "supply": 342952555.237697,
              "volumeUsd": 15967197
            },
            {
              "date": "20261211",
              "holders": 31274,
              "supply": 321510170.673819,
              "volumeUsd": 13229144
            },
            {
              "date": "20261212",
              "holders": 31265,
              "supply": 325868278.967417,
              "volumeUsd": 12143446.5
            },
            {
              "date": "20261213",
              "holders": 31261,
              "supply": 324859337.45847,
              "volumeUsd": 7009150.25
            },
            {
              "date": "20261214",
              "holders": 31449,
              "supply": 338588497.041259,
              "volumeUsd": 15913728.5
            },
            {
              "date": "20261215",
              "holders": 31672,
              "supply": 339666630.960848,
              "volumeUsd": 27859085
            },
            {
              "date": "20261216",
              "holders": 31699,
              "supply": 328572243.779778,
              "volumeUsd": 19381119
            },
            {
              "date": "20261217",
              "holders": 31761,
              "supply": 314500873.238629,
              "volumeUsd": 15085324.5
            },
            {
              "date": "20261218",
              "holders": 31812,
              "supply": 307466231.592859,
              "volumeUsd": 18365830
            },
            {
              "date": "20261219",
              "holders": 31813,
              "supply": 307154668.102616,
              "volumeUsd": 16112449.5
            },
            {
              "date": "20261220",
              "holders": 31824,
              "supply": 309012635.239429,
              "volumeUsd": 14795866
            },
            {
              "date": "20261221",
              "holders": 32426,
              "supply": 318481263.408156,
              "volumeUsd": 31045568
            },
            {
              "date": "20261222",
              "holders": 32307,
              "supply": 299117428.769219,
              "volumeUsd": 30972183
            },
            {
              "date": "20261223",
              "holders": 32326,
              "supply": 300855695.452813,
              "volumeUsd": 24931430
            }
          ],
          "priceSeries": [
            {
              "time": 202611250000,
              "open": 1.0001724,
              "high": 1.0017177,
              "low": 0.9992915,
              "close": 1.00014,
              "volume": 68851383.73709744
            },
            {
              "time": 202611260000,
              "open": 1.00014,
              "high": 1.0089107,
              "low": 0.99928427,
              "close": 1.0001057,
              "volume": 12118116.751075812
            },
            {
              "time": 202611270000,
              "open": 1.0001057,
              "high": 1.005074,
              "low": 0.99814725,
              "close": 1.00009,
              "volume": 18554261.79708365
            },
            {
              "time": 202611280000,
              "open": 1.00009,
              "high": 1.0010434,
              "low": 0.99812514,
              "close": 1.0000802,
              "volume": 6909482.0527208755
            },
            {
              "time": 202611290000,
              "open": 1.0000802,
              "high": 1.0021998,
              "low": 0.99913615,
              "close": 1.0000906,
              "volume": 11488311.50491353
            },
            {
              "time": 202611300000,
              "open": 1.0000906,
              "high": 1.0010864,
              "low": 0.9995279,
              "close": 1.0002896,
              "volume": 27367128.851700302
            },
            {
              "time": 202612010000,
              "open": 1.0002896,
              "high": 1.0078818,
              "low": 0.9982774,
              "close": 1.0003098,
              "volume": 18593254.562464297
            },
            {
              "time": 202612020000,
              "open": 1.0003098,
              "high": 1.0010395,
              "low": 0.99578226,
              "close": 1.0003102,
              "volume": 22861260.53605612
            },
            {
              "time": 202612030000,
              "open": 1.0003102,
              "high": 1.001359,
              "low": 0.999416,
              "close": 1.0001334,
              "volume": 95291891.19155227
            },
            {
              "time": 202612040000,
              "open": 1.0001334,
              "high": 1.0122976,
              "low": 0.9842847,
              "close": 1.0000614,
              "volume": 61427737.09068143
            },
            {
              "time": 202612050000,
              "open": 1.0000614,
              "high": 1.0023218,
              "low": 0.9798878,
              "close": 1.0003102,
              "volume": 78164569.82528159
            },
            {
              "time": 202612060000,
              "open": 1.0003102,
              "high": 1.0019132,
              "low": 0.9966296,
              "close": 1.0001605,
              "volume": 15093693.879811708
            },
            {
              "time": 202612070000,
              "open": 1.0001605,
              "high": 1.0017701,
              "low": 0.99880093,
              "close": 1.0003966,
              "volume": 23032064.1189694
            },
            {
              "time": 202612080000,
              "open": 1.0003966,
              "high": 1.0035415,
              "low": 0.99843603,
              "close": 1.0001646,
              "volume": 15262387.279770669
            },
            {
              "time": 202612090000,
              "open": 1.0001646,
              "high": 1.0016056,
              "low": 0.99716663,
              "close": 1.0004205,
              "volume": 21857682.568870254
            },
            {
              "time": 202612100000,
              "open": 1.0004205,
              "high": 1.0964689,
              "low": 0.9969454,
              "close": 1.0002875,
              "volume": 15832358.96669614
            },
            {
              "time": 202612110000,
              "open": 1.0002875,
              "high": 1.001322,
              "low": 0.9968272,
              "close": 1.0004025,
              "volume": 13217658.097297393
            },
            {
              "time": 202612120000,
              "open": 1.0004025,
              "high": 1.0033742,
              "low": 0.9981617,
              "close": 1.000115,
              "volume": 12138968.463682262
            },
            {
              "time": 202612130000,
              "open": 1.000115,
              "high": 1.0019591,
              "low": 0.9821732,
              "close": 0.99959725,
              "volume": 7008378.80938016
            },
            {
              "time": 202612140000,
              "open": 0.99959725,
              "high": 1.0021932,
              "low": 0.9983706,
              "close": 1.0001395,
              "volume": 15898342.719033092
            },
            {
              "time": 202612150000,
              "open": 1.0001395,
              "high": 1.0014379,
              "low": 0.9991761,
              "close": 1.0001506,
              "volume": 27831418.028855503
            },
            {
              "time": 202612160000,
              "open": 1.0001506,
              "high": 1.0118364,
              "low": 0.9981248,
              "close": 1.000844,
              "volume": 19364232.664165843
            },
            {
              "time": 202612170000,
              "open": 1.000844,
              "high": 1.0018312,
              "low": 0.99810284,
              "close": 1.0002083,
              "volume": 15066669.885164732
            },
            {
              "time": 202612180000,
              "open": 1.0002083,
              "high": 1.0057383,
              "low": 0.99798584,
              "close": 1.0001295,
              "volume": 18349319.40686288
            },
            {
              "time": 202612190000,
              "open": 1.0001295,
              "high": 1.0130981,
              "low": 0.9984617,
              "close": 1.0000801,
              "volume": 16095536.63386843
            },
            {
              "time": 202612200000,
              "open": 1.0000801,
              "high": 1.0024854,
              "low": 0.9961352,
              "close": 1.0002025,
              "volume": 14781389.006377403
            },
            {
              "time": 202612210000,
              "open": 1.0002025,
              "high": 1.0025079,
              "low": 0.99946815,
              "close": 1.0001808,
              "volume": 31024789.775152214
            },
            {
              "time": 202612220000,
              "open": 1.0001808,
              "high": 1.0023524,
              "low": 0.9965638,
              "close": 1.0005686,
              "volume": 30961060.335152656
            },
            {
              "time": 202612230000,
              "open": 1.0005686,
              "high": 1.0047617,
              "low": 0.99771124,
              "close": 1.0001876,
              "volume": 24926120.225652028
            },
            {
              "time": 202612240000,
              "open": 1.0001876,
              "high": 1.0085405,
              "low": 0.9908447,
              "close": 1.0001281,
              "volume": 10643833.458694573
            }
          ]
        },
        "snapshotSha256": "ae3c5ed0612527959309353901155fd0461830b7d08b56dbb6508ce196373a7e"
      },
      "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh": {
        "key": "NVDAX",
        "mint": "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
        "symbol": "NVDAx",
        "name": "NVIDIA xStock",
        "capturedAtUtc": "2026-12-24T07:09:19.806Z",
        "dataMode": "hybrid-solscan",
        "quoteMode": "live-jupiter",
        "endpointsCalled": [
          "solscan:/v2.0/token/meta",
          "solscan:/v2.0/token/statistic",
          "solscan:/v2.0/token/holders",
          "solscan:/v2.0/token/defi/activities",
          "solscan:/v2.0/token/historical-data",
          "solscan:/v2.0/account/metadata/multi",
          "solscan:/v2.0/token/price-ohlcv"
        ],
        "riskScore": 48,
        "riskTier": "ELEVATED",
        "signalsCompleted": 15,
        "signalsTotal": 16,
        "walletClusters": {
          "verdict": "INDEPENDENT_PASS",
          "headline": "4 top wallets inspected (funder 2/4, CEX-filtered 2, timing 0/4): no shared-funder or <=30-slot co-buy links detected",
          "hasTelemetry": true,
          "analyzedWalletCount": 4,
          "effectiveActorCount": 4,
          "atMostEffectiveActors": 4,
          "collapseRatio": 0,
          "rawHhi": 771,
          "effectiveHhi": 771,
          "hhiDelta": 0,
          "walletsWithFunder": 2,
          "walletsWithTiming": 0,
          "walletsWithPublicFunder": 2,
          "excludedPublicFunders": [
            {
              "funder": "D89hHJT5Aqyx1trP6EnGY9jJUB3whgnq3aUvvCqedvzf",
              "label": "Coinbase Hot Wallet 3",
              "walletCount": 1
            },
            {
              "funder": "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu",
              "label": "Bybit Wallet 10",
              "walletCount": 1
            }
          ],
          "creatorLink": {
            "creator": "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS",
            "creatorShort": "S7vYFF...uRaS",
            "createTx": "5CULVqvsANQNjmDGwLRGonD4cbFK9FL92Euat4wuorXVRCAL8qdLfZgPATuLwaaxq4hXrpc2kpi43693Smfic2H1",
            "createdTime": 1749634799,
            "accountLabel": "xStocks Minter",
            "accountTags": [
              "serial_token_creator"
            ],
            "isSerialCreator": true,
            "isRegulatedIssuer": true,
            "activeAgeDays": 578,
            "creatorIsPublicInfra": false,
            "creatorFundedBy": null,
            "creatorFundedByTx": "2ceHkjg52C6q2PxpHyUHM6D4zaL9sq3jUuUHR3WzeDdMedWqm1ndtZKq7LKUR3PZRphkVPEPyY7D2tMKyU2AjYPn",
            "creatorIgnoredPublicFunder": "D89hHJT5Aqyx1trP6EnGY9jJUB3whgnq3aUvvCqedvzf",
            "creatorIgnoredPublicFunderLabel": "Coinbase Hot Wallet 3",
            "creatorInTopHolders": true,
            "creatorHoldingPct": 13.36,
            "creatorFundedPdas": [],
            "directFundedHolders": [],
            "sharedFunderHolders": [],
            "linkedHolderCount": 0,
            "linkedPct": 0,
            "detected": false,
            "severity": "NONE",
            "proofTxs": [
              "5CULVqvsANQNjmDGwLRGonD4cbFK9FL92Euat4wuorXVRCAL8qdLfZgPATuLwaaxq4hXrpc2kpi43693Smfic2H1",
              "2ceHkjg52C6q2PxpHyUHM6D4zaL9sq3jUuUHR3WzeDdMedWqm1ndtZKq7LKUR3PZRphkVPEPyY7D2tMKyU2AjYPn"
            ]
          },
          "clusters": [],
          "edges": [],
          "nodes": [
            {
              "wallet": "3x86a8mi6ryFNYjAr822YSh6KRGq1YGBJLxoUjx2VUYh",
              "short": "3x86a8...VUYh",
              "pct": 22.84,
              "fundedBy": "5PX1SGx4RN9Bb5qA3jTpE1RbZNEwV2cgQjcfxnFoc2uV",
              "fundedByTx": "4s3MFDzunuUvEnKAMK8oJXMXeHS6Dy9cwh19NLbMUw3PVWCCyrBhkwpGJ5C3fLqXDv8ALREoYUe2g9Tw9KD2PrtV",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "S7vYFFWH6BjJyEsdrPQpqpYTqLTrPRK6KW3VwsJuRaS",
              "short": "S7vYFF...uRaS",
              "pct": 13.36,
              "fundedBy": null,
              "fundedByTx": "2ceHkjg52C6q2PxpHyUHM6D4zaL9sq3jUuUHR3WzeDdMedWqm1ndtZKq7LKUR3PZRphkVPEPyY7D2tMKyU2AjYPn",
              "ignoredFunder": "D89hHJT5Aqyx1trP6EnGY9jJUB3whgnq3aUvvCqedvzf",
              "ignoredFunderLabel": "Coinbase Hot Wallet 3",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "9U76mo3WuP28s4kYJ9CMH1CiQh6Ph3r5Zg5awZM5vMQd",
              "short": "9U76mo...vMQd",
              "pct": 8.05,
              "fundedBy": "C2bZeWYEXDmHpsV723TY8xyNcj533DLukeSirH7Gd6Rb",
              "fundedByTx": "4kqHpdcydSZf9yuw7NPN4mpGTrsSD6HyVV8Tja2ToQdE6ejKnojJSjZBtyxhcLEiodMsfJyCTrwfLyk85RMqSJhr",
              "ignoredFunder": null,
              "ignoredFunderLabel": null,
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            },
            {
              "wallet": "77ZFQ2xN6Ykfs163NiP5NhiBieH1DM3PGxNDS73ynqLB",
              "short": "77ZFQ2...nqLB",
              "pct": 2.46,
              "fundedBy": null,
              "fundedByTx": "4XNFNdtpoqv2KvwrjFgBuqWPSanBTyxsJehRvkEqzJnxRTBnnsnAeqAomyT6Bw4metF8X2A4SSyZJUuGjqWkhDZG",
              "ignoredFunder": "iGdFcQoyR2MwbXMHQskhmNsqddZ6rinsipHc4TNSdwu",
              "ignoredFunderLabel": "Bybit Wallet 10",
              "ownerOnCurve": true,
              "ownerType": "eoa-wallet",
              "pdaKind": null,
              "label": null
            }
          ]
        },
        "history": {
          "window": "30D",
          "holdersStart": 239962,
          "holdersEnd": 251437,
          "holdersChangePct": 4.782007151132263,
          "supplyChangePct": 47.77553008365399,
          "priceDrawdownPct": -41.55767636255654,
          "historyDaysCount": 29,
          "candleCount": 358,
          "historySeries": [
            {
              "date": "20261125",
              "holders": 239962,
              "supply": 528927.60678787,
              "volumeUsd": 20511388
            },
            {
              "date": "20261126",
              "holders": 240102,
              "supply": 528927.35176064,
              "volumeUsd": 10510403
            },
            {
              "date": "20261127",
              "holders": 241644,
              "supply": 528927.05395253,
              "volumeUsd": 19394784
            },
            {
              "date": "20261128",
              "holders": 241541,
              "supply": 528926.8652425,
              "volumeUsd": 5438860.5
            },
            {
              "date": "20261129",
              "holders": 241767,
              "supply": 528926.65292403,
              "volumeUsd": 8010588.5
            },
            {
              "date": "20261130",
              "holders": 242395,
              "supply": 528926.49351554,
              "volumeUsd": 16141789
            },
            {
              "date": "20261201",
              "holders": 243578,
              "supply": 528926.2457523,
              "volumeUsd": 18028999
            },
            {
              "date": "20261202",
              "holders": 244061,
              "supply": 528926.04064459,
              "volumeUsd": 13214593.5
            },
            {
              "date": "20261203",
              "holders": 244512,
              "supply": 528925.89259009,
              "volumeUsd": 21314693
            },
            {
              "date": "20261204",
              "holders": 245710,
              "supply": 528925.66397334,
              "volumeUsd": 19116806
            },
            {
              "date": "20261205",
              "holders": 245506,
              "supply": 528925.56263801,
              "volumeUsd": 10035665
            },
            {
              "date": "20261206",
              "holders": 245641,
              "supply": 528925.38374583,
              "volumeUsd": 8904481.5
            },
            {
              "date": "20261207",
              "holders": 245170,
              "supply": 559611.87644155,
              "volumeUsd": 10191626.5
            },
            {
              "date": "20261208",
              "holders": 245831,
              "supply": 559611.65949109,
              "volumeUsd": 9744651
            },
            {
              "date": "20261209",
              "holders": 247917,
              "supply": 590579.09713249,
              "volumeUsd": 21528085
            },
            {
              "date": "20261210",
              "holders": 248056,
              "supply": 621595.74379748,
              "volumeUsd": 12730900
            },
            {
              "date": "20261211",
              "holders": 248278,
              "supply": 653629.91504875,
              "volumeUsd": 9277463
            },
            {
              "date": "20261212",
              "holders": 248078,
              "supply": 653629.71212865,
              "volumeUsd": 2895909.125
            },
            {
              "date": "20261213",
              "holders": 248405,
              "supply": 653629.60872606,
              "volumeUsd": 3139037.25
            },
            {
              "date": "20261214",
              "holders": 248311,
              "supply": 653629.57539219,
              "volumeUsd": 8679318
            },
            {
              "date": "20261215",
              "holders": 248555,
              "supply": 685844.94695739,
              "volumeUsd": 7372480
            },
            {
              "date": "20261216",
              "holders": 249484,
              "supply": 719736.87788956,
              "volumeUsd": 13991867.5
            },
            {
              "date": "20261217",
              "holders": 250869,
              "supply": 752181.39699168,
              "volumeUsd": 20126636
            },
            {
              "date": "20261218",
              "holders": 250806,
              "supply": 752181.25388251,
              "volumeUsd": 9040318.5
            },
            {
              "date": "20261219",
              "holders": 251180,
              "supply": 752181.2095583,
              "volumeUsd": 3797480.125
            },
            {
              "date": "20261220",
              "holders": 251118,
              "supply": 752181.14607587,
              "volumeUsd": 3772067.375
            },
            {
              "date": "20261221",
              "holders": 251171,
              "supply": 752181.01737335,
              "volumeUsd": 9419121.5
            },
            {
              "date": "20261222",
              "holders": 251427,
              "supply": 781625.68662248,
              "volumeUsd": 10462856.5
            },
            {
              "date": "20261223",
              "holders": 251437,
              "supply": 781625.57468956,
              "volumeUsd": 8572302
            }
          ],
          "priceSeries": [
            {
              "time": 202611250000,
              "open": 152.95454,
              "high": 153.4105,
              "low": 141.44373,
              "close": 150.75905,
              "volume": 20499860.462850653
            },
            {
              "time": 202611260000,
              "open": 150.75905,
              "high": 153.81499,
              "low": 148.25882,
              "close": 150.72943,
              "volume": 10504233.514349744
            },
            {
              "time": 202611270000,
              "open": 150.72943,
              "high": 157.98712,
              "low": 145.73207,
              "close": 149.18237,
              "volume": 19378913.314975448
            },
            {
              "time": 202611280000,
              "open": 149.18237,
              "high": 149.91687,
              "low": 146.76004,
              "close": 148.22525,
              "volume": 5437737.404280508
            },
            {
              "time": 202611290000,
              "open": 148.22525,
              "high": 152.87788,
              "low": 147.4096,
              "close": 151.60616,
              "volume": 8006420.0722373
            },
            {
              "time": 202611300000,
              "open": 151.60616,
              "high": 153.58345,
              "low": 146.49332,
              "close": 152.90753,
              "volume": 16131260.916757843
            },
            {
              "time": 202612010000,
              "open": 152.90753,
              "high": 160.63536,
              "low": 151.63814,
              "close": 156.36462,
              "volume": 17927796.947155528
            },
            {
              "time": 202612020000,
              "open": 156.36462,
              "high": 157.26387,
              "low": 149.87848,
              "close": 150.37247,
              "volume": 13137496.827743046
            },
            {
              "time": 202612030000,
              "open": 150.37247,
              "high": 153.39008,
              "low": 145.35823,
              "close": 150.00308,
              "volume": 21213482.044241987
            },
            {
              "time": 202612040000,
              "open": 150.00308,
              "high": 151.38235,
              "low": 133.50105,
              "close": 134.3128,
              "volume": 18832561.127738275
            },
            {
              "time": 202612050000,
              "open": 134.3128,
              "high": 135.31947,
              "low": 130.78574,
              "close": 133.77605,
              "volume": 9844168.098956518
            },
            {
              "time": 202612060000,
              "open": 133.77605,
              "high": 144.1432,
              "low": 133.74268,
              "close": 140.17226,
              "volume": 8884540.796496306
            },
            {
              "time": 202612070000,
              "open": 140.17226,
              "high": 141.84642,
              "low": 127.016205,
              "close": 130.53177,
              "volume": 9940130.691111695
            },
            {
              "time": 202612080000,
              "open": 130.53177,
              "high": 134.98697,
              "low": 129.13626,
              "close": 130.17738,
              "volume": 9591955.708053986
            },
            {
              "time": 202612090000,
              "open": 130.17738,
              "high": 137.85222,
              "low": 126.031334,
              "close": 137.18123,
              "volume": 21212921.661700208
            },
            {
              "time": 202612100000,
              "open": 137.18123,
              "high": 137.34747,
              "low": 124.973854,
              "close": 125.06853,
              "volume": 12431997.014744844
            },
            {
              "time": 202612110000,
              "open": 125.06853,
              "high": 129.26973,
              "low": 123.15499,
              "close": 128.15651,
              "volume": 8884568.079881184
            },
            {
              "time": 202612120000,
              "open": 128.15651,
              "high": 130.49521,
              "low": 126.51237,
              "close": 127.96995,
              "volume": 2828387.5532807517
            },
            {
              "time": 202612130000,
              "open": 127.96995,
              "high": 129.76933,
              "low": 127.29674,
              "close": 128.14577,
              "volume": 2997555.376294655
            },
            {
              "time": 202612140000,
              "open": 128.14577,
              "high": 129.90822,
              "low": 123.53047,
              "close": 124.31711,
              "volume": 7972178.851751795
            },
            {
              "time": 202612150000,
              "open": 124.31711,
              "high": 125.161575,
              "low": 118.664856,
              "close": 119.0129,
              "volume": 7019600.870639714
            },
            {
              "time": 202612160000,
              "open": 119.0129,
              "high": 126.27763,
              "low": 117.72732,
              "close": 125.382195,
              "volume": 13656989.187261708
            },
            {
              "time": 202612170000,
              "open": 125.382195,
              "high": 139.06912,
              "low": 124.273346,
              "close": 134.82574,
              "volume": 19630358.216122467
            },
            {
              "time": 202612180000,
              "open": 134.82574,
              "high": 142.13971,
              "low": 133.40036,
              "close": 141.72629,
              "volume": 8737073.62591524
            },
            {
              "time": 202612190000,
              "open": 141.72629,
              "high": 143.76456,
              "low": 140.58443,
              "close": 140.99666,
              "volume": 3766141.649788861
            },
            {
              "time": 202612200000,
              "open": 140.99666,
              "high": 141.45128,
              "low": 139.08264,
              "close": 140.9987,
              "volume": 3738638.721476132
            },
            {
              "time": 202612210000,
              "open": 140.9987,
              "high": 146.64807,
              "low": 139.39986,
              "close": 142.44524,
              "volume": 9269977.527453402
            },
            {
              "time": 202612220000,
              "open": 142.44524,
              "high": 142.57922,
              "low": 133.864,
              "close": 136.2933,
              "volume": 10162371.569725309
            },
            {
              "time": 202612230000,
              "open": 136.2933,
              "high": 141.84418,
              "low": 133.05339,
              "close": 141.17987,
              "volume": 8330921.728945835
            },
            {
              "time": 202612240000,
              "open": 141.17987,
              "high": 141.29837,
              "low": 139.57764,
              "close": 140.56093,
              "volume": 1253430.7213900886
            }
          ]
        },
        "snapshotSha256": "eadc46f9ba0348e03db3fcc7ad298a3db27141dd5c76805f32ba0fd7ff76d54e"
      }
    },
    "radar": {
      "scannedAt": "2026-12-24T07:09:37.739Z",
      "sourceMode": "live-solscan-l2",
      "endpointsCalled": [
        "solscan:/v2.0/token/trending",
        "rpc:getAccountInfo",
        "rpc:getTokenLargestAccounts",
        "dexscreener:/latest/dex/tokens/:mint",
        "raydium:/pools/info/mint",
        "jupiter:/tokens/v2/search",
        "rugcheck:/v1/tokens/:mint/report",
        "solscan:/v2.0/token/meta",
        "solscan:/v2.0/token/statistic",
        "solscan:/v2.0/token/holders",
        "solscan:/v2.0/token/defi/activities",
        "solscan:/v2.0/token/historical-data",
        "solscan:/v2.0/account/metadata/multi",
        "solscan:/v2.0/token/price-ohlcv",
        "jupiter:/swap/v1/quote"
      ],
      "summary": {
        "scannedCount": 8,
        "failedCount": 0,
        "cabalAlerts": 1,
        "creatorLinkedCount": 0,
        "serialCreatorCount": 1,
        "taxTrapCount": 0,
        "cexFalsePositivesFiltered": 6,
        "criticalOrBlockCount": 2
      },
      "items": [
        {
          "rank": 1,
          "mint": "3hZDcUFZLUUj6wyUmharAmySu5X7NhhXdddbCXvdpump",
          "symbol": "KolMas",
          "name": "KolMas",
          "platform": "pumpfun",
          "riskScore": 42,
          "riskTier": "ELEVATED",
          "verdict": "BLOCK",
          "isToken2022": true,
          "activeFeeBps": 0,
          "cabalVerdict": "CABAL_ALERT",
          "collapsePct": 67,
          "effectiveActorCount": 3,
          "analyzedWalletCount": 9,
          "excludedPublicFunderCount": 0,
          "excludedPublicWalletCount": 0,
          "excludedPublicFunders": [],
          "creatorLinked": false,
          "isSerialCreator": true,
          "creator": "Gn6NbX4dTyXrVLjSkd2Virq4iNfxtqz2JBG8iDNWdf8G",
          "createTx": "WxP5JMxXwXzmW4fsSDFePTGpUziJMyR79B2HpPFtcDVi51TNDWarckBvz5UU4bzcE8FELaPt9JkCqTQid5vdnWj",
          "liquidityUsd": 50030,
          "volume24hUsd": 1672618,
          "price24hChangePct": 18629.64,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "WxP5JMxXwXzmW4fsSDFePTGpUziJMyR79B2HpPFtcDVi51TNDWarckBvz5UU4bzcE8FELaPt9JkCqTQid5vdnWj",
          "headline": "9 top wallets collapse into 3 independent actors (7 wallets = 2.24% supply)"
        },
        {
          "rank": 2,
          "mint": "AZsHEMXd36Bj1EMNXhowJajpUXzrKcK57wW4ZGXVa7yR",
          "symbol": "GUAC",
          "name": "Guacamole",
          "platform": null,
          "riskScore": 31,
          "riskTier": "ELEVATED",
          "verdict": "LIMIT",
          "isToken2022": false,
          "activeFeeBps": 0,
          "cabalVerdict": "COORDINATED_OBSERVATION",
          "collapsePct": 13,
          "effectiveActorCount": 7,
          "analyzedWalletCount": 8,
          "excludedPublicFunderCount": 2,
          "excludedPublicWalletCount": 2,
          "excludedPublicFunders": [
            "Binance.us Hot Wallet",
            "MEXC"
          ],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "EjJxmSmbBdYu8Qu2PcpK8UUnBAmFtGEJpWFPrQqHgUNC",
          "createTx": "5D6Jy1g73diDkRJx6iY7V29pNgbFcGoxxvAHmSTUny6rsBWuLLBu3qgbNDSpG7EQgShi8ef1CNCz7PnSidxvKzXq",
          "liquidityUsd": 253398,
          "volume24hUsd": 1033939,
          "price24hChangePct": 110.19,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "5D6Jy1g73diDkRJx6iY7V29pNgbFcGoxxvAHmSTUny6rsBWuLLBu3qgbNDSpG7EQgShi8ef1CNCz7PnSidxvKzXq",
          "headline": "2 coordinated wallets detected (3.67% supply; 8 wallets -> 7 independent actors)"
        },
        {
          "rank": 3,
          "mint": "9KBNjWVQHwagugZdMvVGhxeQv7DZ7e2Us3oKJK7n8ZQP",
          "symbol": "TODOZZY",
          "name": "TODOZZY",
          "platform": "pumpfun",
          "riskScore": 60,
          "riskTier": "HIGH",
          "verdict": "BLOCK",
          "isToken2022": true,
          "activeFeeBps": 0,
          "cabalVerdict": "INDEPENDENT_PASS",
          "collapsePct": 0,
          "effectiveActorCount": 9,
          "analyzedWalletCount": 9,
          "excludedPublicFunderCount": 0,
          "excludedPublicWalletCount": 0,
          "excludedPublicFunders": [],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "5ceUX9XvKPw22cSvBwQshr53PsuAMm5b8odZ1wPoNzmD",
          "createTx": "2d1cEPnNxnwXYhQdyxoHM8XDpaar646ksZEQzQk3JHffQta6y6PhYYPaqH1zeibGP49BTtJuJaB2fkjU2kcdrkgc",
          "liquidityUsd": 30419,
          "volume24hUsd": 113684,
          "price24hChangePct": 468.07,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "2d1cEPnNxnwXYhQdyxoHM8XDpaar646ksZEQzQk3JHffQta6y6PhYYPaqH1zeibGP49BTtJuJaB2fkjU2kcdrkgc",
          "headline": "9 top wallets inspected (funder 9/9, CEX-filtered 0, timing 1/9): no shared-funder or <=30-slot co-buy links detected"
        },
        {
          "rank": 4,
          "mint": "METAwkXcqyXKy1AtsSgJ8JiUHwGCafnZL38n3vYmeta",
          "symbol": "META",
          "name": "MetaDAO",
          "platform": null,
          "riskScore": 44,
          "riskTier": "ELEVATED",
          "verdict": "LIMIT",
          "isToken2022": false,
          "activeFeeBps": 0,
          "cabalVerdict": "INDEPENDENT_PASS",
          "collapsePct": 0,
          "effectiveActorCount": 7,
          "analyzedWalletCount": 7,
          "excludedPublicFunderCount": 1,
          "excludedPublicWalletCount": 1,
          "excludedPublicFunders": [
            "Coinbase 1"
          ],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "613BRiXuAEn7vibs2oAYzpGW9fXgjzDNuFMM4wPzLdY",
          "createTx": "cdrJcWC37k9UEVHBoUGQ1JGcqHBiRnKPAxPZLLyiG9dQUEdSmWNXLBNvnpemLT3WuxoiwRPEPkysKJyCdq3pZxU",
          "liquidityUsd": 1916904,
          "volume24hUsd": 1414670,
          "price24hChangePct": 80.23,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "cdrJcWC37k9UEVHBoUGQ1JGcqHBiRnKPAxPZLLyiG9dQUEdSmWNXLBNvnpemLT3WuxoiwRPEPkysKJyCdq3pZxU",
          "headline": "7 top wallets inspected (funder 6/7, CEX-filtered 1, timing 0/7): no shared-funder or <=30-slot co-buy links detected"
        },
        {
          "rank": 5,
          "mint": "EpFTb2XcGiMyGLykZ9VYmyPWz2AHEwAggqSbwJpypump",
          "symbol": "IMAGINE",
          "name": "Imagine Game Studio",
          "platform": "pumpfun",
          "riskScore": 42,
          "riskTier": "ELEVATED",
          "verdict": "LIMIT",
          "isToken2022": true,
          "activeFeeBps": 0,
          "cabalVerdict": "INDEPENDENT_PASS",
          "collapsePct": 0,
          "effectiveActorCount": 8,
          "analyzedWalletCount": 8,
          "excludedPublicFunderCount": 3,
          "excludedPublicWalletCount": 3,
          "excludedPublicFunders": [
            "Bitvavo Hot Wallet (2UL8h)",
            "Crypto.com Hot Wallet 2",
            "Kraken Hot Wallet (6LY1J)"
          ],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "8VujHGHzNXcV5yGUvCZwgxEAdFHKfttYbKHqNTxUBZoj",
          "createTx": "3YGKtbHnqS1oXxzfa1aUsZ3ZLyh5BojsLRCsJap5fknVpk1DBkonryA8F3ehui3aZyL1NazhG7XRjXd9vrtkea2K",
          "liquidityUsd": 88684,
          "volume24hUsd": 1233762,
          "price24hChangePct": 387.24,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "3YGKtbHnqS1oXxzfa1aUsZ3ZLyh5BojsLRCsJap5fknVpk1DBkonryA8F3ehui3aZyL1NazhG7XRjXd9vrtkea2K",
          "headline": "8 top wallets inspected (funder 4/8, CEX-filtered 3, timing 0/8): no shared-funder or <=30-slot co-buy links detected"
        },
        {
          "rank": 6,
          "mint": "jyvwyccgffV4eEJfh8guspNe3kjJ2npi1Ta42y1pump",
          "symbol": "WHATX",
          "name": "You Lost Me at X",
          "platform": "pumpfun",
          "riskScore": 34,
          "riskTier": "ELEVATED",
          "verdict": "LIMIT",
          "isToken2022": true,
          "activeFeeBps": 0,
          "cabalVerdict": "INDEPENDENT_PASS",
          "collapsePct": 0,
          "effectiveActorCount": 9,
          "analyzedWalletCount": 9,
          "excludedPublicFunderCount": 0,
          "excludedPublicWalletCount": 0,
          "excludedPublicFunders": [],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "AmuAa1DmzUdrRf7L95iC1CW1oojPhWzsUkxSN4JeYXPT",
          "createTx": "hje1GzaVfefRGvLGZEj1e7cgJQciE5mv1r3Yu4gVPVxWX4sL6Qmv4bkLusLhpgQACcrPZWknWQLkbMDmD6WEMhp",
          "liquidityUsd": 39176,
          "volume24hUsd": 317559,
          "price24hChangePct": 23.4,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "hje1GzaVfefRGvLGZEj1e7cgJQciE5mv1r3Yu4gVPVxWX4sL6Qmv4bkLusLhpgQACcrPZWknWQLkbMDmD6WEMhp",
          "headline": "9 top wallets inspected (funder 9/9, CEX-filtered 0, timing 0/9): no shared-funder or <=30-slot co-buy links detected"
        },
        {
          "rank": 7,
          "mint": "rbCxVXkYJGTCzmt3YTusQTCy63UmnTHoboXM9eGpump",
          "symbol": "MEOWCIA",
          "name": "Meowchiavelli",
          "platform": "pumpfun",
          "riskScore": 34,
          "riskTier": "ELEVATED",
          "verdict": "LIMIT",
          "isToken2022": true,
          "activeFeeBps": 0,
          "cabalVerdict": "INDEPENDENT_PASS",
          "collapsePct": 0,
          "effectiveActorCount": 9,
          "analyzedWalletCount": 9,
          "excludedPublicFunderCount": 0,
          "excludedPublicWalletCount": 0,
          "excludedPublicFunders": [],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "9PHxhMGarif8k8xsecw3ibRTD3gLqAjr5r87UBuo1k8v",
          "createTx": "2MniPMceppVHp2xastwZSupvZRVzLbKcXiiBvSq6uT452sZ1BqU614zNZQKXiSeyj9sWrvYwfMStVdsgqEgG6zWP",
          "liquidityUsd": 114264,
          "volume24hUsd": 644916,
          "price24hChangePct": 311.04,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "2MniPMceppVHp2xastwZSupvZRVzLbKcXiiBvSq6uT452sZ1BqU614zNZQKXiSeyj9sWrvYwfMStVdsgqEgG6zWP",
          "headline": "9 top wallets inspected (funder 9/9, CEX-filtered 0, timing 0/9): no shared-funder or <=30-slot co-buy links detected"
        },
        {
          "rank": 8,
          "mint": "svd6AfM6VTQdQWvF81YXBGy1cSNYunPwdpxdUA9pump",
          "symbol": "PRECIOUS",
          "name": "The Lord of the Chips",
          "platform": "pumpfun",
          "riskScore": 34,
          "riskTier": "ELEVATED",
          "verdict": "LIMIT",
          "isToken2022": true,
          "activeFeeBps": 0,
          "cabalVerdict": "INDEPENDENT_PASS",
          "collapsePct": 0,
          "effectiveActorCount": 9,
          "analyzedWalletCount": 9,
          "excludedPublicFunderCount": 0,
          "excludedPublicWalletCount": 0,
          "excludedPublicFunders": [],
          "creatorLinked": false,
          "isSerialCreator": false,
          "creator": "AmuAa1DmzUdrRf7L95iC1CW1oojPhWzsUkxSN4JeYXPT",
          "createTx": "33VzXqZitkAXdFQ6LG3YXJPEdjjxsnqSU9MFZKU11DxYYHyRNmwFuxVPdX5gFC1ys7bA8NNqL4LZtHkHGnofsv4w",
          "liquidityUsd": 77875,
          "volume24hUsd": 727007,
          "price24hChangePct": 10.38,
          "quoteMode": "live-jupiter",
          "creatorFundedPdaCount": 0,
          "topProofTx": "33VzXqZitkAXdFQ6LG3YXJPEdjjxsnqSU9MFZKU11DxYYHyRNmwFuxVPdX5gFC1ys7bA8NNqL4LZtHkHGnofsv4w",
          "headline": "9 top wallets inspected (funder 9/9, CEX-filtered 0, timing 1/9): no shared-funder or <=30-slot co-buy links detected"
        }
      ],
      "radarSha256": "c9553bab3de83b09dbd74556496266449d2ee82d1dd4cf026d3a0a596cadb67b"
    },
    "packSha256": "b87fce7b2f2486acc79815594f2da7bdd785a47d4fa8f4e1bf39fe45749e8411"
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
