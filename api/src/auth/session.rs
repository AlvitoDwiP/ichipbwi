use sha2::{Digest, Sha256};

pub const SESSION_COOKIE_NAME: &str = "ichip_sid";
pub const SESSION_TTL_SECS: i64 = 30 * 24 * 60 * 60; // 30 days

pub fn generate_session_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|e| format!("rng error: {e}"))?;
    Ok(hex::encode(bytes))
}

pub fn hash_session_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn build_session_cookie(token: &str, max_age_secs: i64) -> String {
    format!("{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age={max_age_secs}")
}

pub fn build_clear_session_cookie() -> String {
    format!("{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0")
}

pub fn extract_session_token(cookie_header: &str) -> Option<String> {
    for part in cookie_header.split(';') {
        let trimmed = part.trim();
        if let Some(val) = trimmed.strip_prefix(&format!("{SESSION_COOKIE_NAME}=")) {
            let token = val.trim();
            if !token.is_empty() {
                return Some(token.to_string());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_session_cookie_flags_and_extraction() {
        let token = generate_session_token().unwrap();
        assert_eq!(token.len(), 64);

        let hashed = hash_session_token(&token);
        assert_eq!(hashed.len(), 64);
        assert_ne!(hashed, token);

        let cookie = build_session_cookie(&token, SESSION_TTL_SECS);
        assert!(cookie.contains("ichip_sid="));
        assert!(cookie.contains("HttpOnly"));
        assert!(cookie.contains("Secure"));
        assert!(cookie.contains("SameSite=Lax"));
        assert!(cookie.contains("Max-Age=2592000"));

        let header = format!("foo=bar; ichip_sid={token}; theme=light");
        assert_eq!(extract_session_token(&header).as_deref(), Some(token.as_str()));
        assert_eq!(extract_session_token("foo=bar"), None);
    }
}
