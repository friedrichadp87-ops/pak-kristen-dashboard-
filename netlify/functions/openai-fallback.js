/**
 * OpenAI fallback endpoint for Dashboard PAK.
 * The OpenAI key is read only on the server from Netlify environment variables.
 * Firebase Auth is checked before a paid AI request is made.
 */
const FIREBASE_WEB_API_KEY = "AIzaSyDTkHcciVrs19NCozlNmQ0DVBtV0zdyuC0";
const MAIN_SITE_ORIGIN = "https://pakristen.netlify.app";
const OPENAI_MODEL = "gpt-6-luna";
const MAX_PROMPT_CHARS = 18000;
const MAX_OUTPUT_TOKENS = 700;

function jsonResponse(statusCode, payload, origin) {
    return {
        statusCode,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": origin || MAIN_SITE_ORIGIN,
            "Access-Control-Allow-Headers": "Content-Type, Authorization",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Vary": "Origin"
        },
        body: JSON.stringify(payload)
    };
}

function originDiizinkan(origin) {
    if (!origin) return true;
    const deployUrl = String(process.env.URL || "").replace(/\/$/, "");
    if (origin === MAIN_SITE_ORIGIN || (deployUrl && origin === deployUrl)) return true;
    return /^https:\/\/(?:deploy-preview-\d+|[a-z0-9-]+)--pakristen\.netlify\.app$/i.test(origin);
}

exports.handler = async function(event) {
    const origin = event.headers?.origin || event.headers?.Origin || "";

    if (event.httpMethod === "OPTIONS") {
        if (!originDiizinkan(origin)) return jsonResponse(403, { error: "Origin tidak diizinkan." }, MAIN_SITE_ORIGIN);
        return jsonResponse(204, {}, origin || MAIN_SITE_ORIGIN);
    }
    if (!["GET", "POST"].includes(event.httpMethod)) {
        return jsonResponse(405, { error: "Metode tidak diizinkan." }, origin || MAIN_SITE_ORIGIN);
    }
    if (!originDiizinkan(origin)) {
        return jsonResponse(403, { error: "Domain aplikasi tidak diizinkan mengakses layanan AI." }, MAIN_SITE_ORIGIN);
    }

    const authHeader = event.headers?.authorization || event.headers?.Authorization || "";
    const idToken = String(authHeader).replace(/^Bearer\\s+/i, "").trim();
    if (!idToken) {
        return jsonResponse(401, { error: "Sesi login guru tidak ditemukan. Silakan masuk kembali." }, origin);
    }

    // Status dapat diperiksa dari halaman Pengaturan tanpa pernah mengirimkan isi API Key.
    if (event.httpMethod === "GET") {
        try {
            const verifyResponse = await fetch(
                "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(FIREBASE_WEB_API_KEY),
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ idToken })
                }
            );
            const verified = await verifyResponse.json().catch(() => ({}));
            const user = Array.isArray(verified?.users) ? verified.users[0] : null;
            if (!verifyResponse.ok || !user || user.disabled === true) {
                return jsonResponse(401, { error: "Sesi login guru tidak valid atau sudah berakhir." }, origin);
            }
            const configured = Boolean(String(process.env.OPENAI_API_KEY || "").trim())
                && String(process.env.OPENAI_FALLBACK_ENABLED || "true").toLowerCase() !== "false";
            return jsonResponse(200, {
                configured,
                model: OPENAI_MODEL,
                message: configured ? "OpenAI siap digunakan sebagai cadangan." : "OPENAI_API_KEY belum disiapkan."
            }, origin);
        } catch (error) {
            console.error("OpenAI status check error:", error?.message || error);
            return jsonResponse(502, { error: "Tidak dapat memeriksa status OpenAI saat ini." }, origin);
        }
    }

    if (String(process.env.OPENAI_FALLBACK_ENABLED || "true").toLowerCase() === "false") {
        return jsonResponse(503, { error: "AI cadangan OpenAI sedang dinonaktifkan oleh administrator." }, origin);
    }
    const openAiKey = String(process.env.OPENAI_API_KEY || "").trim();
    if (!openAiKey) {
        return jsonResponse(503, { error: "API Key OpenAI belum dipasang di Netlify Environment Variables (OPENAI_API_KEY)." }, origin);
    }

    try {
        const rawBody = event.isBase64Encoded
            ? Buffer.from(event.body || "", "base64").toString("utf8")
            : (event.body || "{}");
        const body = JSON.parse(rawBody);
        const prompt = String(body?.prompt || "").trim();
        if (!prompt) return jsonResponse(400, { error: "Prompt koreksi AI kosong." }, origin);
        if (prompt.length > MAX_PROMPT_CHARS) {
            return jsonResponse(413, { error: "Teks koreksi terlalu panjang untuk jalur AI cadangan. Pecah atau pendekkan jawaban siswa." }, origin);
        }

        // Verify the Firebase ID token. In this application, Firebase Auth accounts
        // are teacher/admin accounts; student portal sessions use a separate login flow.
        const verifyResponse = await fetch(
            "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(FIREBASE_WEB_API_KEY),
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ idToken })
            }
        );
        const verified = await verifyResponse.json().catch(() => ({}));
        const firebaseUser = Array.isArray(verified?.users) ? verified.users[0] : null;
        if (!verifyResponse.ok || !firebaseUser || firebaseUser.disabled === true) {
            return jsonResponse(401, { error: "Sesi login guru tidak valid atau sudah berakhir. Silakan masuk kembali." }, origin);
        }

        // Short server-side timeout fits Netlify's synchronous function execution window.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        let aiResponse;
        try {
            aiResponse = await fetch("https://api.openai.com/v1/responses", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": "Bearer " + openAiKey
                },
                body: JSON.stringify({
                    model: OPENAI_MODEL,
                    input: prompt,
                    reasoning: { effort: "none" },
                    max_output_tokens: MAX_OUTPUT_TOKENS,
                    store: false
                }),
                signal: controller.signal
            });
        } catch (networkError) {
            if (networkError?.name === "AbortError") {
                return jsonResponse(504, { error: "OpenAI tidak menyelesaikan respons dalam batas waktu server. Silakan ulangi koreksi." }, origin);
            }
            return jsonResponse(502, { error: "Server tidak berhasil menghubungi OpenAI. Periksa koneksi Netlify." }, origin);
        } finally {
            clearTimeout(timer);
        }

        const result = await aiResponse.json().catch(() => ({}));
        if (!aiResponse.ok || result?.error) {
            const status = Number(aiResponse.status) || 502;
            const apiMessage = String(result?.error?.message || "OpenAI API menolak permintaan.").slice(0, 240);
            return jsonResponse(status >= 400 && status < 600 ? status : 502, {
                error: "OpenAI API gagal (HTTP " + status + "): " + apiMessage,
                code: result?.error?.code || "OPENAI_API_ERROR"
            }, origin);
        }

        const outputText = (Array.isArray(result?.output) ? result.output : [])
            .filter(item => item?.type === "message")
            .flatMap(item => Array.isArray(item.content) ? item.content : [])
            .filter(part => part?.type === "output_text" && typeof part.text === "string")
            .map(part => part.text)
            .join("\n")
            .trim();

        if (!outputText || result?.status !== "completed") {
            return jsonResponse(502, {
                error: "OpenAI tidak menghasilkan jawaban koreksi yang lengkap. Tidak ada nilai yang disimpan.",
                code: "OPENAI_EMPTY_OR_INCOMPLETE"
            }, origin);
        }

        return jsonResponse(200, {
            text: outputText,
            provider: "OpenAI",
            model: OPENAI_MODEL,
            usage: result?.usage || null
        }, origin);
    } catch (error) {
        console.error("OpenAI fallback function error:", error?.message || error);
        return jsonResponse(400, { error: "Permintaan AI cadangan tidak dapat diproses. " + String(error?.message || "Kesalahan data.") }, origin);
    }
};
