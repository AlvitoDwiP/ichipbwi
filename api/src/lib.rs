pub mod auth;
pub mod domain;
pub mod routes;

use worker::*;

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let url = req.url()?;
    let path = url.path().to_string();
    let method = req.method();

    if path == "/api/health" && method == Method::Get {
        return Response::from_json(&serde_json::json!({
            "ok": true,
            "service": "ichip-api"
        }));
    }

    if path.starts_with("/api/") {
        let db = env.d1("DB")?;

        return match (method, path.as_str()) {
            (Method::Post, "/api/auth/bootstrap") => routes::auth::handle_bootstrap(req, &db).await,
            (Method::Post, "/api/auth/login") => routes::auth::handle_login(req, &db).await,
            (Method::Post, "/api/auth/logout") => routes::auth::handle_logout(req, &db).await,
            (Method::Get, "/api/auth/me") => routes::auth::handle_me(req, &db).await,
            (Method::Get, "/api/admin/users") => routes::auth::handle_list_users(req, &db).await,
            (Method::Post, "/api/admin/users") => routes::auth::handle_create_user(req, &db).await,
            (Method::Patch, p) if p.starts_with("/api/admin/users/") => {
                let id_str = p.trim_start_matches("/api/admin/users/");
                match id_str.parse::<i64>() {
                    Ok(id) => routes::auth::handle_update_user(req, &db, id).await,
                    Err(_) => routes::auth::json_error(400, "ID user tidak valid"),
                }
            }
            _ => routes::auth::json_error(404, "Endpoint tidak ditemukan"),
        };
    }

    env.assets("ASSETS")?.fetch_request(req).await
}
