const crypto = require("crypto");

const COOKIE_NAME = "routenyll.sid";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

function signSessionId(sessionId) {
    return crypto
        .createHmac("sha256", process.env.SESSION_SECRET)
        .update(sessionId)
        .digest("hex");
}

function verifySessionCookie(value) {
    if (!value) return null;

    const separator = value.lastIndexOf(".");
    if (separator === -1) return null;

    const sessionId = value.slice(0, separator);
    const suppliedSignature = value.slice(separator + 1);

    if (!/^[a-f0-9-]{36}$/i.test(sessionId)) return null;
    if (!/^[a-f0-9]{64}$/i.test(suppliedSignature)) return null;

    const expectedSignature = signSessionId(sessionId);

    const supplied = Buffer.from(suppliedSignature, "hex");
    const expected = Buffer.from(expectedSignature, "hex");

    if (
        supplied.length !== expected.length ||
        !crypto.timingSafeEqual(supplied, expected)
    ) {
        return null;
    }

    return sessionId;
}

function sessionMiddleware(req, res, next) {
    try {
        if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
            throw new Error("SESSION_SECRET is missing or too short.");
        }

        const cookies = (req.headers.cookie || "")
            .split(";")
            .map(cookie => cookie.trim());

        const sessionCookie = cookies.find(cookie =>
            cookie.startsWith(`${COOKIE_NAME}=`)
        );

        const cookieValue = sessionCookie
            ? sessionCookie.slice(COOKIE_NAME.length + 1)
            : null;

        let sessionId = verifySessionCookie(cookieValue);

        if (!sessionId) {
            sessionId = crypto.randomUUID();

            const signature = signSessionId(sessionId);
            const secure = process.env.NODE_ENV === "production"
                ? "; Secure"
                : "";

            res.append(
                "Set-Cookie",
                `${COOKIE_NAME}=${sessionId}.${signature}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}${secure}`
            );
        }

        req.sessionId = sessionId;
        next();
    } catch (error) {
        console.error("Session middleware failed:", error.message);
        res.status(500).json({
            error: "Unable to establish an anonymous session."
        });
    }
}

module.exports = sessionMiddleware;
