/**
 * Server-side HTML form extractor.
 * Pulls out only the form-relevant elements from raw HTML so we can send
 * a compact, structured JSON to Mistral instead of raw full-page HTML.
 * Uses simple regex — no DOM dependency on the server.
 */

function stripTags(str) {
    return String(str || "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&[a-z#0-9]+;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function extractAttr(attrsStr, attrName) {
    const re = new RegExp(
        attrName + "\\s*=\\s*(?:\"([^\"]*?)\"|'([^']*?)'|([^\\s>]+))",
        "i"
    );
    const m = String(attrsStr || "").match(re);
    if (!m) return "";
    return (m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] || "").trim();
}

function extractFormElements(html) {
    const raw = String(html || "");

    // Page title
    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 200) : "";

    // Top headings (h1–h3, up to 6)
    const headings = [];
    const headingRe = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
    let m;
    while ((m = headingRe.exec(raw)) !== null && headings.length < 6) {
        const text = stripTags(m[2]).slice(0, 120);
        if (text) headings.push(text);
    }

    // Form open tags (action / method / id)
    const formTags = [];
    const formTagRe = /<form([^>]*?)>/gi;
    while ((m = formTagRe.exec(raw)) !== null) {
        formTags.push({
            id: extractAttr(m[1], "id"),
            action: extractAttr(m[1], "action"),
            method: (extractAttr(m[1], "method") || "GET").toUpperCase(),
        });
    }

    // Labels: build id/name → label text map
    const labels = {};
    const labelRe = /<label([^>]*?)>([\s\S]*?)<\/label>/gi;
    while ((m = labelRe.exec(raw)) !== null) {
        const forAttr = extractAttr(m[1], "for");
        const text = stripTags(m[2]).slice(0, 80);
        if (forAttr && text) labels[forAttr] = text;
    }

    const inputs = [];

    // <input> elements
    const inputRe = /<input([^>]*?)(?:\s*\/?>)/gi;
    while ((m = inputRe.exec(raw)) !== null) {
        const attrs = m[1];
        const type = (extractAttr(attrs, "type") || "text").toLowerCase();
        if (["hidden", "submit", "reset", "button", "image", "file"].includes(type)) continue;
        const id = extractAttr(attrs, "id");
        const name = extractAttr(attrs, "name");
        if (!id && !name) continue;
        inputs.push({
            tag: "input",
            type,
            id,
            name,
            placeholder: extractAttr(attrs, "placeholder").slice(0, 100),
            required: /\brequired\b/i.test(attrs),
            autocomplete: extractAttr(attrs, "autocomplete"),
            label: labels[id] || labels[name] || "",
        });
    }

    // <select> elements
    const selectRe = /<select([^>]*?)>([\s\S]*?)<\/select>/gi;
    while ((m = selectRe.exec(raw)) !== null) {
        const attrs = m[1];
        const inner = m[2];
        const id = extractAttr(attrs, "id");
        const name = extractAttr(attrs, "name");
        if (!id && !name) continue;
        const options = [];
        const optRe = /<option([^>]*?)>([\s\S]*?)<\/option>/gi;
        let o;
        while ((o = optRe.exec(inner)) !== null && options.length < 12) {
            const val = extractAttr(o[1], "value");
            const text = stripTags(o[2]).slice(0, 60);
            if (text && text.toLowerCase() !== "select" && text !== "--") {
                options.push(val || text);
            }
        }
        inputs.push({
            tag: "select",
            type: "select",
            id,
            name,
            required: /\brequired\b/i.test(attrs),
            label: labels[id] || labels[name] || "",
            options,
        });
    }

    // <textarea> elements
    const textareaRe = /<textarea([^>]*?)>/gi;
    while ((m = textareaRe.exec(raw)) !== null) {
        const attrs = m[1];
        const id = extractAttr(attrs, "id");
        const name = extractAttr(attrs, "name");
        if (!id && !name) continue;
        inputs.push({
            tag: "textarea",
            type: "textarea",
            id,
            name,
            placeholder: extractAttr(attrs, "placeholder").slice(0, 100),
            required: /\brequired\b/i.test(attrs),
            label: labels[id] || labels[name] || "",
        });
    }

    return { title, headings, forms: formTags, inputs };
}

module.exports = { extractFormElements };
