import { describe, assert, test } from "vitest";
import { getTokenPayload, isTokenExpired, isTokenPastExpiry } from "@/tools/jwt";

describe("jwt", function () {
    describe("getTokenPayload()", function () {
        test("Should extract JWT payload without validation", function () {
            const token =
                "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0ZXN0IjoxMjN9.da77dJt5jjPU43vaaCr6WeHEXrxzB37b0edfjwyD-2M";

            const payload = getTokenPayload(token);

            assert.deepEqual(payload, { test: 123 });
        });

        test("Should read a payload whose base64url has - or _ in it", function () {
            // A JWT is base64url. These come out with `-` or `_` where plain
            // base64 has `+` or `/`, which `atob` does not read: the payload came
            // back empty, and with it the token counted as expired.
            const payloads = [
                { email: "a~b@example.com", exp: 9999999999 },
                { note: "ab?", exp: 9999999999 },
                { name: "ÿ>ÿ?ÿ", exp: 9999999999 },
                { id: "\u00ff\u00fe\u00fd", exp: 9999999999 },
            ];
            for (const payload of payloads) {
                const part = Buffer.from(JSON.stringify(payload)).toString("base64url");
                assert.match(part, /[-_]/, JSON.stringify(payload));

                const token = "eyJhbGciOiJIUzI1NiJ9." + part + ".signature";

                assert.deepEqual(getTokenPayload(token), payload);
                assert.isFalse(isTokenExpired(token));
            }
        });

        test("Should read a payload with characters outside ASCII", function () {
            const payload = {
                email: "zoë@exämple.com",
                name: "Łukasz 🦊 مرحبا",
                exp: 9999999999,
            };
            const part = Buffer.from(JSON.stringify(payload)).toString("base64url");

            assert.deepEqual(getTokenPayload("h." + part + ".s"), payload);
        });

        test("Should read a payload with or without base64 padding", function () {
            for (const payload of [{ a: 1 }, { ab: 1 }, { abc: 1 }]) {
                const json = JSON.stringify(payload);
                assert.deepEqual(
                    getTokenPayload("h." + Buffer.from(json).toString("base64") + ".s"),
                    payload,
                );
                assert.deepEqual(
                    getTokenPayload(
                        "h." + Buffer.from(json).toString("base64url") + ".s",
                    ),
                    payload,
                );
            }
        });

        test("Should fallback to empty object on anything that is not a token", function () {
            const testCases: any[] = [
                "a",
                ".",
                "..",
                "a..c",
                "a.!!!.c",
                "a.bnVsbA.c", // null
                42,
                null,
                undefined,
                {},
            ];
            for (let i in testCases) {
                assert.deepEqual(getTokenPayload(testCases[i]), {}, "scenario " + i);
            }
        });

        test("Should fallback to empty object on invalid JWT string", function () {
            const testCases = ["", "abc", "a.b.c"];
            for (let i in testCases) {
                const test = testCases[i];
                const payload = getTokenPayload(test);
                assert.deepEqual(payload, {}, "scenario " + i);
            }
        });
    });

    describe("isTokenPastExpiry()", function () {
        test("Should be true only for a token that says it has run out", function () {
            const now = Math.floor(Date.now() / 1000);
            const token = (payload: object) =>
                "h." + Buffer.from(JSON.stringify(payload)).toString("base64url") + ".s";

            assert.isTrue(isTokenPastExpiry(token({ exp: now - 1 })));
            assert.isTrue(isTokenPastExpiry(token({ exp: 1 })));
            assert.isFalse(isTokenPastExpiry(token({ exp: now + 60 })));
            // nothing is known about these, so nothing is claimed
            assert.isFalse(isTokenPastExpiry(token({ id: "u1" })));
            assert.isFalse(isTokenPastExpiry(token({ exp: "soon" })));
            assert.isFalse(isTokenPastExpiry("an-opaque-api-token"));
            assert.isFalse(isTokenPastExpiry(""));
        });
    });

    describe("isTokenExpired()", function () {
        test("Should successfully verify that a JWT token is expired or not", function () {
            const testCases = [
                // invalid JWT string
                [true, ""],
                // token with empty payload is also considered invalid JWT string
                [
                    true,
                    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.Et9HFtf9R3GEMA0IICOfFMVXY7kkTX1wr4qCyhIf58U",
                ],
                // token without exp param
                [
                    false,
                    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0ZXN0IjoxMjN9.da77dJt5jjPU43vaaCr6WeHEXrxzB37b0edfjwyD-2M",
                ],
                // token with exp param in the past
                [
                    true,
                    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0ZXN0IjoxMjMsImV4cCI6MTYyNDc4ODAwMH0.WOzXh8TQh6fBXJJlOvHktBuv7D8eSyrYx4_IBj2Deyo",
                ],
                // token with exp param in the future
                [
                    false,
                    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ0ZXN0IjoxMjMsImV4cCI6MTkwODc4NDgwMH0.vVbRVx-Bs7pusxfU8TTTOEtNcUEYSzmJUboC68PB5iE",
                ],
            ];
            for (let i in testCases) {
                const test = testCases[i];
                assert.equal(isTokenExpired(test[1] as string), test[0], "scenario " + i);
            }
        });
    });
});
