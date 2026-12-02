export function createSearchParams(params) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== null && value !== undefined) {
            searchParams.set(key, String(value));
        }
    }
    return searchParams;
}
export function updateSearchParams(currentParams, updates) {
    const next = new URLSearchParams(currentParams);
    for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === undefined) {
            next.delete(key);
        }
        else {
            next.set(key, String(value));
        }
    }
    return next;
}
export function getStringParam(searchParams, name, options) {
    const raw = searchParams.get(name);
    let value = raw ?? options?.defaultValue ?? "";
    if (options?.trim ?? true)
        value = value.trim();
    if (options?.lowercase)
        value = value.toLowerCase();
    return value;
}
export function getOptionalStringParam(searchParams, name, options) {
    const value = getStringParam(searchParams, name, { ...options, defaultValue: "" });
    return value === "" ? null : value;
}
export function getIntParam(searchParams, name, options) {
    const raw = searchParams.get(name);
    if (raw == null || raw === "") {
        return options?.defaultValue ?? null;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
        return options?.defaultValue ?? null;
    }
    let value = parsed;
    if (typeof options?.min === "number")
        value = Math.max(options.min, value);
    if (typeof options?.max === "number")
        value = Math.min(options.max, value);
    return value;
}
export function getListParam(searchParams, name, options) {
    const separator = options?.separator ?? "|";
    const raw = searchParams.get(name);
    if (raw == null || raw === "")
        return [];
    const values = raw
        .split(separator)
        .map((value) => ((options?.trim ?? true) ? value.trim() : value))
        .filter((value) => value !== "");
    return options?.lowercase ? values.map((value) => value.toLowerCase()) : values;
}
/**
 * Set a repeatable parameter as one delimited value (the form most routers and
 * static hosts preserve). An empty list clears the parameter, so it composes
 * with `updateSearchParams`.
 */
export function setListParam(updates, name, values, options) {
    const separator = options?.separator ?? "|";
    const cleaned = values
        .map((value) => ((options?.trim ?? true) ? value.trim() : value))
        .filter((value) => value !== "");
    return { ...updates, [name]: cleaned.length ? cleaned.join(separator) : null };
}
export function setSearchParamsWithUpdates(setSearchParams, updates, options) {
    setSearchParams((prev) => updateSearchParams(prev, updates), options);
}
export function withPageReset(updates, pageParam = "page") {
    if (!pageParam)
        return updates;
    return { ...updates, [pageParam]: null };
}
