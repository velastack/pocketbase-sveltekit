import { BaseAuthStore } from "./BaseAuthStore";
import { getTokenPayload } from "@/tools/jwt";
import type { Cookies } from "@sveltejs/kit";

// Derived from `Cookies` so the option types follow the installed SvelteKit version
// (Kit 2 requires `path`, Kit 3 makes it optional and uses cookie 1.x's `SerializeOptions`).
type CookieSetOptions = NonNullable<Parameters<Cookies["set"]>[2]>;
type CookieDeleteOptions = NonNullable<Parameters<Cookies["delete"]>[1]>;

const defaultCookieKey = "pb_auth";

export class SvelteKitAuthStore extends BaseAuthStore {
    constructor() {
        super();
    }

    /**
     * The store as the value of its cookie, for SvelteKit's `cookies.set()`:
     * the JSON of the token and the record, not yet URL-encoded, since
     * `cookies.set()` does that.
     *
     * It is read back out of what `exportToCookie()` writes with its default
     * encoding, which is the encoding SvelteKit applies. So the record is
     * trimmed when the cookie as the browser gets it would pass 4096 bytes,
     * and any record makes a cookie: one with `=` or `;` in a field, or with
     * characters outside Latin-1.
     */
    getCookie(key = defaultCookieKey): string {
        const pair = this.exportToCookie(undefined, key).split(";")[0];

        return decodeURIComponent(pair.slice(pair.indexOf("=") + 1));
    }

    /**
     * Writes the store to SvelteKit's cookies.
     *
     * Unless `opts` says how long the cookie lasts (`expires` or `maxAge`),
     * it expires with its token. PocketBase answers 401 to every request
     * that carries an expired token, public endpoints included, so a cookie
     * should never outlive the token in it.
     */
    saveCookie(cookies: Cookies, key = defaultCookieKey, opts?: CookieSetOptions) {
        const options: { [key: string]: any } = Object.assign({ path: "/" }, opts);

        if (!("expires" in options) && !("maxAge" in options)) {
            const exp = getTokenPayload(this.token).exp;
            if (typeof exp === "number") {
                options.expires = new Date(exp * 1000);
            }
        }

        cookies.set(key, this.getCookie(key), options as CookieSetOptions);
    }

    clearCookie(
        cookies: Cookies,
        key = defaultCookieKey,
        opts: CookieDeleteOptions = {
            path: "/",
        },
    ) {
        cookies.delete(key, opts);
    }
}
