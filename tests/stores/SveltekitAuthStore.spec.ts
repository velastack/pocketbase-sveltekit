import { describe, assert, test } from "vitest";
import type { Cookies } from "@sveltejs/kit";
import { SvelteKitAuthStore } from "@/stores/SveltekitAuthStore";
import { cookieSerialize, SerializeOptions } from "@/tools/cookie";
import { dummyJWT } from "../mocks";

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;

/**
 * SvelteKit's `cookies`, as far as the store uses it: `set()` URL-encodes
 * the value and refuses a name and value of more than 4096 bytes (in dev),
 * which is also where a browser stops keeping the cookie.
 */
function kitCookies() {
    const written: Array<{ name: string; value: string; options: SerializeOptions }> = [];

    const cookies = {
        set(name: string, value: string, options: SerializeOptions = {}) {
            const size =
                new TextEncoder().encode(name).length +
                new TextEncoder().encode(encodeURIComponent(value)).length;
            if (size > 4096) {
                throw new Error(`Cookie "${name}" is too large, and will be discarded`);
            }
            written.push({ name, value, options });
        },
        delete(name: string, options: SerializeOptions = {}) {
            cookies.set(name, "", Object.assign({}, options, { maxAge: 0 }));
        },
    };

    return {
        cookies: cookies as unknown as Cookies,
        written,
        /** The `Set-Cookie` header SvelteKit sends for the last cookie written. */
        setCookie() {
            const last = written[written.length - 1];
            return cookieSerialize(last.name, last.value, last.options);
        },
        /** What the browser sends back on its next request. */
        cookieHeader() {
            return this.setCookie().split(";")[0];
        },
    };
}

/** Sign-in on one request, the session read back on the next. */
function roundTrip(
    record: { [key: string]: any },
    token = dummyJWT({ exp: inAnHour() }),
) {
    const store = new SvelteKitAuthStore();
    store.save(token, record as any);

    const kit = kitCookies();
    store.saveCookie(kit.cookies);

    const next = new SvelteKitAuthStore();
    next.loadFromCookie(kit.cookieHeader());

    return { store, next, kit };
}

describe("SvelteKitAuthStore", function () {
    describe("getCookie()", function () {
        test("Should return the token and the record as JSON", function () {
            const store = new SvelteKitAuthStore();
            const token = dummyJWT({ exp: inAnHour() });
            store.save(token, { id: "u1", email: "ann@example.com" } as any);

            assert.deepEqual(JSON.parse(store.getCookie()), {
                token,
                record: { id: "u1", email: "ann@example.com" },
            });
        });

        test("Should return an empty session for an empty store", function () {
            const store = new SvelteKitAuthStore();

            assert.deepEqual(JSON.parse(store.getCookie()), { token: "", record: null });
        });

        // each of these made a cookie that could not be read back, or none at all
        const awkward: Array<[string, { [key: string]: any }]> = [
            ["an equals sign", { id: "u1", website: "https://example.com/?a=b&c=d" }],
            ["a semicolon", { id: "u1", bio: "one; two; three" }],
            ["characters outside Latin-1", { id: "u1", name: "Łukasz Żółć" }],
            ["an emoji", { id: "u1", name: "Ann 🦊" }],
            ["right-to-left text", { id: "u1", name: "مرحبا" }],
            ["quotes and backslashes", { id: "u1", name: 'the "real" \\ one' }],
            ["a percent sign", { id: "u1", bio: "100% %7B not an escape" }],
            ["a comma and spaces", { id: "u1", name: "Doe, Jane  A." }],
            ["a line break", { id: "u1", bio: "one\ntwo\r\nthree\ttab" }],
            ["nested data", { id: "u1", settings: { a: [1, "=", { b: ";" }] } }],
        ];

        for (const [name, record] of awkward) {
            test("Should survive a record with " + name, function () {
                const { store, next } = roundTrip(record);

                assert.equal(next.token, store.token);
                assert.deepEqual(next.record, record as any);
                assert.isTrue(next.isValid);
            });
        }
    });

    describe("saveCookie()", function () {
        test("Should write a cookie SvelteKit accepts and the next request reads back", function () {
            const record = { id: "u1", email: "ann@example.com", name: "Ann" };
            const { store, next, kit } = roundTrip(record);

            assert.equal(kit.written.length, 1);
            assert.equal(kit.written[0].name, "pb_auth");
            assert.equal(next.token, store.token);
            assert.deepEqual(next.record, record as any);
        });

        test("Should expire the cookie with its token by default", function () {
            const exp = inAnHour();
            const { kit } = roundTrip({ id: "u1" }, dummyJWT({ exp }));

            assert.equal(kit.written[0].options.path, "/");
            assert.equal(kit.written[0].options.expires?.getTime(), exp * 1000);
            assert.notProperty(kit.written[0].options, "maxAge");
        });

        test("Should leave the lifetime alone when the caller sets one", function () {
            const store = new SvelteKitAuthStore();
            store.save(dummyJWT({ exp: inAnHour() }), { id: "u1" } as any);

            const withMaxAge = kitCookies();
            store.saveCookie(withMaxAge.cookies, "pb_auth", { path: "/", maxAge: 60 });
            assert.equal(withMaxAge.written[0].options.maxAge, 60);
            assert.notProperty(withMaxAge.written[0].options, "expires");

            const expires = new Date(Date.now() + 1000);
            const withExpires = kitCookies();
            store.saveCookie(withExpires.cookies, "pb_auth", { path: "/", expires });
            assert.equal(withExpires.written[0].options.expires, expires);

            // a session cookie, asked for by name
            const session = kitCookies();
            store.saveCookie(session.cookies, "pb_auth", {
                path: "/",
                expires: undefined,
            });
            assert.isUndefined(session.written[0].options.expires);
        });

        test("Should keep the caller's other options, and add the path", function () {
            const store = new SvelteKitAuthStore();
            store.save(dummyJWT({ exp: inAnHour() }), { id: "u1" } as any);
            const kit = kitCookies();

            store.saveCookie(kit.cookies, "session", {
                httpOnly: true,
                secure: true,
                sameSite: "lax",
            } as any);

            assert.equal(kit.written[0].name, "session");
            assert.equal(kit.written[0].options.path, "/");
            assert.equal(kit.written[0].options.httpOnly, true);
            assert.equal(kit.written[0].options.sameSite, "lax");
            assert.match(
                kit.setCookie(),
                /^session=.*; Path=\/; Expires=.*; HttpOnly; Secure; SameSite=Lax$/,
            );
        });

        test("Should set no expiry for a token that has none", function () {
            const { kit } = roundTrip({ id: "u1" }, dummyJWT({ id: "u1" }));

            assert.notProperty(kit.written[0].options, "expires");
        });

        test("Should trim a record too large for a cookie, and keep the session", function () {
            // 2 KB of JSON is 6 KB once its quotes and braces are URL-encoded:
            // more than a browser keeps. The cookie has to shrink by what the
            // browser will see, not by what the JSON measures.
            const record = {
                id: "u1",
                email: "ann@example.com",
                collectionId: "_pb_users_auth_",
                collectionName: "users",
                verified: true,
                bio: '"quoted" {braces} '.repeat(120),
            };
            const { store, next, kit } = roundTrip(record);

            assert.isAtMost(kit.setCookie().split(";")[0].length, 4096);
            assert.equal(next.token, store.token);
            assert.isTrue(next.isValid);
            assert.deepEqual(next.record, {
                id: "u1",
                email: "ann@example.com",
                collectionId: "_pb_users_auth_",
                collectionName: "users",
                verified: true,
            } as any);
        });

        test("Should trim by bytes, not by characters", function () {
            // 1500 characters, each nine bytes in a cookie
            const record = {
                id: "u1",
                email: "ann@example.com",
                name: "界".repeat(1500),
            };
            const { next, kit } = roundTrip(record);

            assert.isAtMost(kit.setCookie().split(";")[0].length, 4096);
            assert.isTrue(next.isValid);
            assert.deepEqual(next.record, { id: "u1", email: "ann@example.com" } as any);
        });
    });

    describe("clearCookie()", function () {
        test("Should delete the cookie on the path it was set for", function () {
            const store = new SvelteKitAuthStore();
            const kit = kitCookies();

            store.clearCookie(kit.cookies);

            assert.equal(kit.written[0].name, "pb_auth");
            assert.equal(kit.written[0].value, "");
            assert.equal(kit.written[0].options.path, "/");
            assert.equal(kit.written[0].options.maxAge, 0);
        });

        test("Should leave the store itself alone", function () {
            const store = new SvelteKitAuthStore();
            store.save("token", { id: "u1" } as any);

            store.clearCookie(kitCookies().cookies);

            assert.equal(store.token, "token");
        });
    });

    describe("loadFromCookie()", function () {
        const good = () => {
            const store = new SvelteKitAuthStore();
            store.save(dummyJWT({ exp: inAnHour() }), { id: "u1" } as any);
            const kit = kitCookies();
            store.saveCookie(kit.cookies);
            return { store, cookie: kit.cookieHeader() };
        };

        test("Should find the session among the browser's other cookies", function () {
            const { store, cookie } = good();
            const next = new SvelteKitAuthStore();

            next.loadFromCookie("theme=dark; " + cookie + "; team=abc; flash=%7B%7D");

            assert.equal(next.token, store.token);
            assert.deepEqual(next.record, { id: "u1" } as any);
        });

        const broken: Array<[string, string]> = [
            ["no cookies at all", ""],
            ["other cookies only", "theme=dark; team=abc"],
            ["an empty value", "pb_auth="],
            ["text that is not JSON", "pb_auth=hello"],
            ["JSON cut short", "pb_auth=%7B%22token%22%3A%22abc"],
            ["a JSON string", "pb_auth=%22token%22"],
            ["a JSON array", "pb_auth=%5B1%2C2%5D"],
            ["JSON null", "pb_auth=null"],
            ["a token that is not a string", "pb_auth=%7B%22token%22%3A42%7D"],
            [
                "a token that is an object",
                "pb_auth=%7B%22token%22%3A%7B%22a%22%3A1%7D%7D",
            ],
            ["a broken escape", "pb_auth=%E0%A4%A"],
        ];

        for (const [name, header] of broken) {
            test("Should come up empty, not throw, for " + name, function () {
                const store = new SvelteKitAuthStore();
                store.save("old", { id: "old" } as any);

                store.loadFromCookie(header);

                assert.equal(store.token, "");
                assert.isNull(store.record);
                assert.isFalse(store.isValid);
            });
        }

        test("Should take a record only when it is an object", function () {
            const token = dummyJWT({ exp: inAnHour() });
            for (const record of ['"admin"', "42", "true", "[1]"]) {
                const store = new SvelteKitAuthStore();

                store.loadFromCookie(
                    "pb_auth=" +
                        encodeURIComponent(
                            '{"token":"' + token + '","record":' + record + "}",
                        ),
                );

                assert.equal(store.token, token, record);
                assert.isNull(store.record, record);
            }
        });

        test("Should load an expired session as not valid", function () {
            const store = new SvelteKitAuthStore();
            store.save(dummyJWT({ exp: 1 }), { id: "u1" } as any);
            const kit = kitCookies();
            store.saveCookie(kit.cookies);

            const next = new SvelteKitAuthStore();
            next.loadFromCookie(kit.cookieHeader());

            assert.equal(next.token, store.token);
            assert.isFalse(next.isValid);
        });
    });
});
