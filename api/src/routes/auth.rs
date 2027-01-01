use serde::{Deserialize, Serialize};
use worker::*;

use crate::auth::password::{hash_password, verify_password};
use crate::auth::rbac::{authorize, AccessLevel, AuthUser, Role};
use crate::auth::session::{
    build_clear_session_cookie, build_session_cookie, extract_session_token,
    generate_session_token, hash_session_token, SESSION_TTL_SECS,
};

pub fn json_error(status: u16, message: &str) -> Result<Response> {
    let mut resp = Response::from_json(&serde_json::json!({ "error": message }))?;
    resp = resp.with_status(status);
    Ok(resp)
}

#[derive(Deserialize)]
struct SessionRow {
    id: i64,
    username: String,
    display_name: String,
    role: String,
    is_active: i64,
}

pub async fn resolve_session_user(req: &Request, db: &D1Database) -> Result<Option<AuthUser>> {
    let Some(cookie_hdr) = req.headers().get("Cookie")? else {
        return Ok(None);
    };
    let Some(token) = extract_session_token(&cookie_hdr) else {
        return Ok(None);
    };
    let token_hash = hash_session_token(&token);
    let stmt = db.prepare(
        "SELECT u.id, u.username, u.display_name, u.role, u.is_active
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?1 AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         LIMIT 1",
    );
    let row: Option<SessionRow> = stmt.bind(&[token_hash.into()])?.first(None).await?;
    let Some(r) = row else {
        return Ok(None);
    };
    if r.is_active == 0 {
        return Ok(None);
    }
    let Some(role) = Role::from_db(&r.role) else {
        return Ok(None);
    };
    Ok(Some(AuthUser {
        id: r.id,
        username: r.username,
        display_name: r.display_name,
        role,
    }))
}

pub async fn require_access(
    req: &Request,
    db: &D1Database,
    level: AccessLevel,
) -> std::result::Result<AuthUser, Response> {
    let user = match resolve_session_user(req, db).await {
        Ok(u) => u,
        Err(_) => return Err(json_error(500, "Session lookup failed").unwrap()),
    };
    match authorize(user.as_ref(), level) {
        Ok(()) => Ok(user.unwrap()),
        Err((status, msg)) => Err(json_error(status, msg).unwrap()),
    }
}

pub async fn log_activity(
    db: &D1Database,
    user: &AuthUser,
    action: &str,
    target_type: &str,
    target_id: &str,
    detail: serde_json::Value,
) {
    let detail_str = detail.to_string();
    let stmt = db.prepare(
        "INSERT INTO activity_logs (user_id, role, action, target_type, target_id, detail_json)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    );
    if let Ok(bound) = stmt.bind(&[
        (user.id as f64).into(),
        user.role.as_str().into(),
        action.into(),
        target_type.into(),
        target_id.into(),
        detail_str.into(),
    ]) {
        let _ = bound.run().await;
    }
}

#[derive(Deserialize)]
struct BootstrapPayload {
    username: String,
    display_name: String,
    password: String,
}

#[derive(Deserialize)]
struct CountRow {
    cnt: i64,
}

pub async fn handle_bootstrap(mut req: Request, db: &D1Database) -> Result<Response> {
    let count: Option<CountRow> = db
        .prepare("SELECT COUNT(*) AS cnt FROM users")
        .first(None)
        .await?;
    if count.map(|c| c.cnt).unwrap_or(0) > 0 {
        return json_error(403, "Admin sudah terdaftar");
    }
    let body: BootstrapPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format data tidak valid"),
    };
    let username = body.username.trim().to_lowercase();
    let display_name = body.display_name.trim();
    if username.len() < 3 || display_name.is_empty() || body.password.len() < 6 {
        return json_error(400, "Username min 3 huruf dan password min 6 karakter");
    }
    let password_hash = match hash_password(&body.password) {
        Ok(h) => h,
        Err(_) => return json_error(500, "Gagal memproses password"),
    };
    db.prepare(
        "INSERT INTO users (username, display_name, role, password_hash, is_active)
         VALUES (?1, ?2, 'admin', ?3, 1)",
    )
    .bind(&[username.clone().into(), display_name.into(), password_hash.into()])?
    .run()
    .await?;

    Response::from_json(&serde_json::json!({
        "ok": true,
        "username": username,
        "role": "admin"
    }))
}

#[derive(Deserialize)]
struct LoginPayload {
    username: String,
    password: String,
}

#[derive(Deserialize)]
struct UserAuthRow {
    id: i64,
    username: String,
    display_name: String,
    role: String,
    password_hash: String,
    is_active: i64,
}

pub async fn handle_login(mut req: Request, db: &D1Database) -> Result<Response> {
    let body: LoginPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format login tidak valid"),
    };
    let username = body.username.trim().to_lowercase();
    let row: Option<UserAuthRow> = db
        .prepare(
            "SELECT id, username, display_name, role, password_hash, is_active
             FROM users WHERE username = ?1 LIMIT 1",
        )
        .bind(&[username.into()])?
        .first(None)
        .await?;

    let Some(user) = row else {
        return json_error(401, "Username atau password salah");
    };
    if user.is_active == 0 || !verify_password(&body.password, &user.password_hash) {
        return json_error(401, "Username atau password salah");
    }
    let Some(role) = Role::from_db(&user.role) else {
        return json_error(500, "Role akun tidak valid");
    };

    let token = match generate_session_token() {
        Ok(t) => t,
        Err(_) => return json_error(500, "Gagal membuat sesi"),
    };
    let token_hash = hash_session_token(&token);
    db.prepare(
        "INSERT INTO sessions (token_hash, user_id, role, expires_at)
         VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+30 days'))",
    )
    .bind(&[
        token_hash.into(),
        (user.id as f64).into(),
        role.as_str().into(),
    ])?
    .run()
    .await?;

    let auth_user = AuthUser {
        id: user.id,
        username: user.username,
        display_name: user.display_name,
        role,
    };
    let mut resp = Response::from_json(&serde_json::json!({ "user": auth_user }))?;
    resp.headers_mut()
        .set("Set-Cookie", &build_session_cookie(&token, SESSION_TTL_SECS))?;
    Ok(resp)
}

pub async fn handle_logout(req: Request, db: &D1Database) -> Result<Response> {
    if let Some(cookie_hdr) = req.headers().get("Cookie")? {
        if let Some(token) = extract_session_token(&cookie_hdr) {
            let token_hash = hash_session_token(&token);
            let _ = db
                .prepare("DELETE FROM sessions WHERE token_hash = ?1")
                .bind(&[token_hash.into()])?
                .run()
                .await;
        }
    }
    let mut resp = Response::from_json(&serde_json::json!({ "ok": true }))?;
    resp.headers_mut()
        .set("Set-Cookie", &build_clear_session_cookie())?;
    Ok(resp)
}

pub async fn handle_me(req: Request, db: &D1Database) -> Result<Response> {
    let count: Option<CountRow> = db
        .prepare("SELECT COUNT(*) AS cnt FROM users")
        .first(None)
        .await?;
    let needs_bootstrap = count.map(|c| c.cnt).unwrap_or(0) == 0;
    let user = resolve_session_user(&req, db).await?;
    match user {
        Some(u) => Response::from_json(&serde_json::json!({
            "user": u,
            "needs_bootstrap": false
        })),
        None => {
            let mut resp = Response::from_json(&serde_json::json!({
                "user": null,
                "needs_bootstrap": needs_bootstrap
            }))?;
            resp = resp.with_status(401);
            Ok(resp)
        }
    }
}

#[derive(Serialize, Deserialize)]
struct UserListRow {
    id: i64,
    username: String,
    display_name: String,
    role: String,
    is_active: i64,
    created_at: String,
}

pub async fn handle_list_users(req: Request, db: &D1Database) -> Result<Response> {
    if let Err(resp) = require_access(&req, db, AccessLevel::AdminOnly).await {
        return Ok(resp);
    }
    let rows = db
        .prepare(
            "SELECT id, username, display_name, role, is_active, created_at
             FROM users ORDER BY id ASC",
        )
        .all()
        .await?
        .results::<UserListRow>()?;
    Response::from_json(&serde_json::json!({ "users": rows }))
}

#[derive(Deserialize)]
struct CreateUserPayload {
    username: String,
    display_name: String,
    role: String,
    password: String,
}

pub async fn handle_create_user(mut req: Request, db: &D1Database) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: CreateUserPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format data tidak valid"),
    };
    let username = body.username.trim().to_lowercase();
    let display_name = body.display_name.trim();
    let Some(role) = Role::from_db(body.role.trim()) else {
        return json_error(400, "Role harus admin atau kasir");
    };
    if username.len() < 3 || display_name.is_empty() || body.password.len() < 6 {
        return json_error(400, "Username min 3 huruf dan password min 6 karakter");
    }
    let password_hash = match hash_password(&body.password) {
        Ok(h) => h,
        Err(_) => return json_error(500, "Gagal memproses password"),
    };
    let res = db
        .prepare(
            "INSERT INTO users (username, display_name, role, password_hash, is_active)
             VALUES (?1, ?2, ?3, ?4, 1)",
        )
        .bind(&[
            username.clone().into(),
            display_name.into(),
            role.as_str().into(),
            password_hash.into(),
        ])?
        .run()
        .await;
    if res.is_err() {
        return json_error(409, "Username sudah digunakan");
    }
    log_activity(
        db,
        &actor,
        "create_user",
        "user",
        &username,
        serde_json::json!({ "role": role.as_str() }),
    )
    .await;
    let mut resp = Response::from_json(&serde_json::json!({ "ok": true, "username": username }))?;
    resp = resp.with_status(201);
    Ok(resp)
}

#[derive(Deserialize)]
struct UpdateUserPayload {
    display_name: Option<String>,
    is_active: Option<bool>,
    password: Option<String>,
}

pub async fn handle_update_user(mut req: Request, db: &D1Database, user_id: i64) -> Result<Response> {
    let actor = match require_access(&req, db, AccessLevel::AdminOnly).await {
        Ok(u) => u,
        Err(resp) => return Ok(resp),
    };
    let body: UpdateUserPayload = match req.json().await {
        Ok(b) => b,
        Err(_) => return json_error(400, "Format data tidak valid"),
    };
    if let Some(name) = body.display_name {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            db.prepare("UPDATE users SET display_name = ?1 WHERE id = ?2")
                .bind(&[trimmed.into(), (user_id as f64).into()])?
                .run()
                .await?;
        }
    }
    if let Some(active) = body.is_active {
        if !active && actor.id == user_id {
            return json_error(400, "Tidak bisa menonaktifkan akun sendiri");
        }
        let val = if active { 1.0 } else { 0.0 };
        db.prepare("UPDATE users SET is_active = ?1 WHERE id = ?2")
            .bind(&[val.into(), (user_id as f64).into()])?
            .run()
            .await?;
        if !active {
            let _ = db
                .prepare("DELETE FROM sessions WHERE user_id = ?1")
                .bind(&[(user_id as f64).into()])?
                .run()
                .await;
        }
    }
    if let Some(pw) = body.password {
        if pw.len() < 6 {
            return json_error(400, "Password baru minimal 6 karakter");
        }
        let hash = match hash_password(&pw) {
            Ok(h) => h,
            Err(_) => return json_error(500, "Gagal memproses password"),
        };
        db.prepare("UPDATE users SET password_hash = ?1 WHERE id = ?2")
            .bind(&[hash.into(), (user_id as f64).into()])?
            .run()
            .await?;
    }
    log_activity(
        db,
        &actor,
        "update_user",
        "user",
        &user_id.to_string(),
        serde_json::json!({ "updated": true }),
    )
    .await;
    Response::from_json(&serde_json::json!({ "ok": true }))
}
