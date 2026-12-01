# pocketbase-sveltekit changelog

Changes specific to this fork. Everything else comes from upstream
[pocketbase/js-sdk](https://ganigeorgiev.com/git/pocketbase/js-sdk) and is
listed in `CHANGELOG.md`.

Each release uses upstream's version number when it is free on npm. If a
fork-only release has already taken that number, the release goes out as the
next free patch version.

## Unreleased

- `SvelteKitAuthStore.getCookie()` and `saveCookie()` make a cookie from any record. They serialized the JSON unencoded and cut the value out of the result, which threw on a character outside Latin-1 (a user called Łukasz, an emoji) and cut the value short at the first `=` or `;` in a field. The record is also trimmed by the size the browser will see, after URL-encoding, where it used to be measured before it: a record of about 1.5 KB made a cookie over the 4096 bytes a browser keeps.

- `saveCookie()` expires the cookie with its token unless `expires` or `maxAge` is given, and adds `path: "/"` to options that have none. PocketBase answers 401 to every request that carries an expired token, so a cookie should not outlive the one in it. `getCookie()` takes the cookie key, for the size check.

- A token whose `exp` has passed is no longer sent as `Authorization`. PocketBase turns away any request that comes with one, sign-in and password reset included, so an expired token left in the store locked its owner out. A token without `exp`, or one that is not a JWT, is sent as before, and so is an `Authorization` header the caller sets. New export: `isTokenPastExpiry()`.

- `getTokenPayload()` reads base64url. A payload whose encoding has `-` or `_` in it (an email with `~` or `?`, most text outside ASCII) came back empty, and `isTokenExpired()` then said the token had expired.

- `loadFromCookie()` no longer throws on a cookie whose value is the JSON `null`, and takes only a string for the token and an object for the record.

- The client `impersonate()` returns uses the fetch of the client it came from. With a base URL relative to the app, as in a SvelteKit hook, it could not make a request.

## 0.28.2

- `SvelteKitAuthStore` cookie option types now derive from SvelteKit's own `Cookies` type instead of `cookie`'s `CookieSerializeOptions`, so they match both SvelteKit 2 and 3 (where `path` is optional).

- Declared `@sveltejs/kit` (`^2.0.0 || ^3.0.0`) as an optional peer dependency.
