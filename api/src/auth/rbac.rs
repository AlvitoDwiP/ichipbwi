use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Admin,
    Kasir,
}

impl Role {
    pub fn as_str(&self) -> &'static str {
        match self {
            Role::Admin => "admin",
            Role::Kasir => "kasir",
        }
    }

    pub fn from_db(s: &str) -> Option<Self> {
        match s {
            "admin" => Some(Role::Admin),
            "kasir" => Some(Role::Kasir),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthUser {
    pub id: i64,
    pub username: String,
    pub display_name: String,
    pub role: Role,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AccessLevel {
    Staff,
    AdminOnly,
}

pub fn authorize(
    user: Option<&AuthUser>,
    required: AccessLevel,
) -> Result<(), (u16, &'static str)> {
    let Some(u) = user else {
        return Err((401, "Unauthorized"));
    };
    match (required, u.role) {
        (AccessLevel::Staff, Role::Admin | Role::Kasir) => Ok(()),
        (AccessLevel::AdminOnly, Role::Admin) => Ok(()),
        (AccessLevel::AdminOnly, Role::Kasir) => Err((403, "Forbidden")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rbac_kasir_denied_admin_only() {
        let admin = AuthUser {
            id: 1,
            username: "owner".to_string(),
            display_name: "Owner ichip".to_string(),
            role: Role::Admin,
        };
        let kasir = AuthUser {
            id: 2,
            username: "kasir1".to_string(),
            display_name: "Kasir 1".to_string(),
            role: Role::Kasir,
        };

        assert_eq!(authorize(None, AccessLevel::Staff), Err((401, "Unauthorized")));
        assert_eq!(authorize(None, AccessLevel::AdminOnly), Err((401, "Unauthorized")));
        assert_eq!(authorize(Some(&kasir), AccessLevel::Staff), Ok(()));
        assert_eq!(authorize(Some(&kasir), AccessLevel::AdminOnly), Err((403, "Forbidden")));
        assert_eq!(authorize(Some(&admin), AccessLevel::Staff), Ok(()));
        assert_eq!(authorize(Some(&admin), AccessLevel::AdminOnly), Ok(()));
    }
}
