/**
 * Secure OpenAI key settings for Dashboard PAK.
 * The browser never reads the secret back. Netlify stores it as a secret
 * production environment variable. NETLIFY_API_TOKEN must be set on Netlify.
 */
const FIREBASE_WEB_API_KEY = "AIzaSyDTkHcciVrs19NCozlNmQ0DVBtV0zdyuC0";
const MAIN_ORIGIN = "https://pakristen.netlify.app";
const SITE_ID = process.env.NETLIFY_SITE_ID || "pakristen.netlify.app";
const KEY_NAME = "OPENAI_API_KEY";

function response(statusCode, payload, origin) {
    return {
        statusCode,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": origin || MAIN_ORIGIN,
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Vary": "Origin"
        },
        body: JSON.stringify(payload)
    };
}

function allowedOrigin(origin) {
    if (!origin) return true;
    const deployUrl = String(process.env.URL || "").replace(/\/$/, "");
    if (origin === MAIN_ORIGIN || (deployUrl && origin === deployUrl)) return true;
    return /^https:\/\/(?:deploy-preview-\d+|[a-z0-9-]+)--pakristen\.netlify\.app$/i.test(origin);
}

async function authenticate(event) {
    const header = event.headers?.authorization || event.headers?.Authorization || "";
    const idToken = String(header).replace(/^Bearer\s+/i, "").trim();
    if (!idToken) return { error: "Sesi login guru tidak ditemukan. Silakan masuk kembali.", status: 401 };
    const verify = await fetch(
        "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(FIREBASE_WEB_API_KEY),
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Referer": MAIN_ORIGIN + "/"
            },
            body: JSON.stringify({ idToken })
        }
    );
    const result = await verify.json().catch(() => ({}));
    const user = Array.isArray(result?.users) ? result.users[0] : null;
    if (!verify.ok || !user || user.disabled === true) {
        return { error: "Sesi login guru tidak valid atau sudah berakhir.", status: 401 };
    }
    const allowedEmail = String(process.env.OPENAI_SETTINGS_ADMIN_EMAIL || "").trim().toLowerCase();
    if (allowedEmail && String(user.email || "").toLowerCase() !== allowedEmail) {
        return { error: "Akun ini tidak memiliki izin untuk mengubah API Key OpenAI.", status: 403 };
    }
    return { user };
}

async function netlifyRequest(path, method = "GET", body) {
    const token = String(process.env.NETLIFY_API_TOKEN || "").trim();
    if (!token) {
        const error = new Error("NETLIFY_API_TOKEN belum dipasang pada Environment Variables Netlify.");
        error.code = "NETLIFY_TOKEN_MISSING";
        throw error;
    }
    const options = {
        method,
        headers: {
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json"
        }
    };
    if (body !== undefined) options.body = JSON.stringify(body);
    const result = await fetch("https://api.netlify.com/api/v1" + path, options);
    const data = await result.json().catch(() => ({}));
    return { response: result, data };
}

async function getSiteAccount() {
    const siteResult = await netlifyRequest("/sites/" + encodeURIComponent(SITE_ID));
    if (!siteResult.response.ok) {
        throw new Error("Netlify tidak dapat membaca informasi situs (HTTP " + siteResult.response.status + "). Pastikan NETLIFY_API_TOKEN dan NETLIFY_SITE_ID benar.");
    }
    const account = String(siteResult.data?.account_slug || siteResult.data?.account_id || "").trim();
    if (!account) throw new Error("Netlify tidak mengembalikan identitas akun situs.");
    return account;
}

async function getVariable(account) {
    const path = "/accounts/" + encodeURIComponent(account) + "/env/" + KEY_NAME + "?site_id=" + encodeURIComponent(SITE_ID);
    return await netlifyRequest(path);
}

exports.handler = async function(event) {
    const origin = event.headers?.origin || event.headers?.Origin || "";
    if (event.httpMethod === "OPTIONS") {
        if (!allowedOrigin(origin)) return response(403, { error: "Origin tidak diizinkan." }, MAIN_ORIGIN);
        return response(204, {}, origin || MAIN_ORIGIN);
    }
    if (event.httpMethod !== "POST") return response(405, { error: "Metode tidak diizinkan." }, origin || MAIN_ORIGIN);
    if (!allowedOrigin(origin)) return response(403, { error: "Domain aplikasi tidak diizinkan." }, MAIN_ORIGIN);

    try {
        const auth = await authenticate(event);
        if (auth.error) return response(auth.status, { error: auth.error }, origin);
        const raw = event.isBase64Encoded
            ? Buffer.from(event.body || "", "base64").toString("utf8")
            : (event.body || "{}");
        const body = JSON.parse(raw);
        const action = String(body?.action || "status").toLowerCase();

        const netlifyToken = String(process.env.NETLIFY_API_TOKEN || "").trim();
        if (!netlifyToken) {
            return response(503, {
                configured: false,
                setupRequired: true,
                error: "Satu kali pengaturan diperlukan: tambahkan NETLIFY_API_TOKEN pada Environment Variables Netlify agar dashboard dapat menyimpan API Key OpenAI secara aman."
            }, origin);
        }

        const account = await getSiteAccount();
        const variableResult = await getVariable(account);
        const exists = variableResult.response.ok;

        if (action === "status") {
            if (!exists && variableResult.response.status !== 404) {
                throw new Error("Gagal memeriksa status API Key OpenAI di Netlify (HTTP " + variableResult.response.status + ").");
            }
            return response(200, {
                configured: exists,
                keyName: KEY_NAME,
                message: exists ? "API Key OpenAI sudah tersimpan sebagai secret di Netlify." : "API Key OpenAI belum disimpan."
            }, origin);
        }

        if (action !== "save") return response(400, { error: "Aksi tidak dikenal." }, origin);
        const key = String(body?.apiKey || "").trim();
        if (!/^sk-[A-Za-z0-9_-]{20,}$/.test(key) || key.length > 1024) {
            return response(400, { error: "Format API Key OpenAI tidak sesuai. Tempel API Key resmi yang diawali sk-." }, origin);
        }

        const values = [{ context: "production", value: key }];
        let saved;
        const envPath = "/accounts/" + encodeURIComponent(account) + "/env/" + KEY_NAME + "?site_id=" + encodeURIComponent(SITE_ID);
        if (exists) {
            saved = await netlifyRequest(envPath, "PUT", {
                key: KEY_NAME,
                values,
                is_secret: true
            });
        } else if (variableResult.response.status === 404) {
            saved = await netlifyRequest(
                "/accounts/" + encodeURIComponent(account) + "/env?site_id=" + encodeURIComponent(SITE_ID),
                "POST",
                [{ key: KEY_NAME, values, is_secret: true }]
            );
        } else {
            throw new Error("Tidak dapat memastikan status variabel API Key OpenAI di Netlify.");
        }
        if (!saved.response.ok) {
            throw new Error("Netlify menolak penyimpanan API Key (HTTP " + saved.response.status + "). Periksa hak akses token Netlify.");
        }

        // Netlify requires a new deployment for environment variable changes to take effect.
        let deployTriggered = false;
        let deployMessage = "";
        try {
            const build = await netlifyRequest(
                "/sites/" + encodeURIComponent(SITE_ID) + "/builds?branch=main",
                "POST"
            );
            deployTriggered = build.response.ok;
            if (!deployTriggered) deployMessage = "Kunci tersimpan, tetapi deploy otomatis gagal (HTTP " + build.response.status + "). Jalankan Trigger deploy → Deploy site di Netlify.";
        } catch (buildError) {
            deployMessage = "Kunci tersimpan. Jalankan Trigger deploy → Deploy site di Netlify agar perubahan aktif.";
        }

        return response(200, {
            configured: true,
            saved: true,
            deployTriggered,
            message: deployTriggered
                ? "API Key OpenAI berhasil disimpan sebagai secret. Deploy produksi sedang dipicu."
                : deployMessage
        }, origin);
    } catch (error) {
        console.error("OpenAI settings error:", error?.message || error);
        return response(500, { error: String(error?.message || "Pengaturan OpenAI gagal diproses.") }, origin);
    }
};
