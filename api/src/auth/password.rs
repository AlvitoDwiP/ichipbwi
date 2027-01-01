use hmac::Hmac;
use pbkdf2::pbkdf2;
use sha2::Sha256;

pub const PBKDF2_ITERATIONS: u32 = 100_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthError {
    EmptyPassword,
    RandomFailure,
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn hash_password(plain: &str) -> Result<String, AuthError> {
    if plain.is_empty() {
        return Err(AuthError::EmptyPassword);
    }
    let mut salt = [0u8; 16];
    getrandom::getrandom(&mut salt).map_err(|_| AuthError::RandomFailure)?;
    let mut dk = [0u8; 32];
    let _ = pbkdf2::<Hmac<Sha256>>(plain.as_bytes(), &salt, PBKDF2_ITERATIONS, &mut dk);
    Ok(format!(
        "pbkdf2_sha256${PBKDF2_ITERATIONS}${}${}",
        hex::encode(salt),
        hex::encode(dk)
    ))
}

pub fn verify_password(plain: &str, stored: &str) -> bool {
    if plain.is_empty() {
        return false;
    }
    let parts: Vec<&str> = stored.split('$').collect();
    if parts.len() != 4 || parts[0] != "pbkdf2_sha256" {
        return false;
    }
    let Ok(iters) = parts[1].parse::<u32>() else {
        return false;
    };
    if iters < 10_000 || iters > 500_000 {
        return false;
    }
    let (Ok(salt), Ok(expected)) = (hex::decode(parts[2]), hex::decode(parts[3])) else {
        return false;
    };
    let mut dk = vec![0u8; expected.len()];
    let _ = pbkdf2::<Hmac<Sha256>>(plain.as_bytes(), &salt, iters, &mut dk);
    ct_eq(&dk, &expected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_password_hash_verify_roundtrip_and_wrong_password() {
        let hashed = hash_password("ichip-rahasia-2027").unwrap();
        assert!(hashed.starts_with("pbkdf2_sha256$100000$"));
        assert!(verify_password("ichip-rahasia-2027", &hashed));
        assert!(!verify_password("salah-password", &hashed));
        assert!(!verify_password("", &hashed));
        assert_eq!(hash_password(""), Err(AuthError::EmptyPassword));
    }
}
