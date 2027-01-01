pub mod auth;
pub mod domain;
pub mod routes;

use worker::*;

fn parse_id(path: &str, prefix: &str, suffix: &str) -> Option<i64> {
    let trimmed = path.strip_prefix(prefix)?.strip_suffix(suffix)?;
    trimmed.parse::<i64>().ok()
}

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
            // Auth & Users
            (Method::Post, "/api/auth/bootstrap") => routes::auth::handle_bootstrap(req, &db).await,
            (Method::Post, "/api/auth/login") => routes::auth::handle_login(req, &db).await,
            (Method::Post, "/api/auth/logout") => routes::auth::handle_logout(req, &db).await,
            (Method::Get, "/api/auth/me") => routes::auth::handle_me(req, &db).await,
            (Method::Get, "/api/admin/users") => routes::auth::handle_list_users(req, &db).await,
            (Method::Post, "/api/admin/users") => routes::auth::handle_create_user(req, &db).await,
            (Method::Patch, p) if p.starts_with("/api/admin/users/") => {
                match parse_id(p, "/api/admin/users/", "") {
                    Some(id) => routes::auth::handle_update_user(req, &db, id).await,
                    None => routes::auth::json_error(400, "ID user tidak valid"),
                }
            }

            // Public Catalog, Order, Tracking & Ratings
            (Method::Get, "/api/public/catalog") => routes::catalog::handle_public_catalog(&db).await,
            (Method::Post, "/api/public/orders") => {
                routes::public_orders::handle_create_public_order(req, &db).await
            }
            (Method::Get, p) if p.starts_with("/api/public/tracking/") && !p.ends_with("/ratings") => {
                let code = p.trim_start_matches("/api/public/tracking/");
                routes::public_orders::handle_public_tracking(&db, code).await
            }
            (Method::Post, p) if p.starts_with("/api/public/tracking/") && p.ends_with("/ratings") => {
                let code = p
                    .trim_start_matches("/api/public/tracking/")
                    .trim_end_matches("/ratings");
                routes::public_orders::handle_submit_ratings(req, &db, code).await
            }

            // Staff quick stock & Ready switch
            (Method::Get, "/api/admin/catalog") => routes::catalog::handle_admin_catalog(req, &db).await,
            (Method::Patch, "/api/staff/store/ready-open") => {
                routes::catalog::handle_toggle_ready_open(req, &db).await
            }
            (Method::Patch, p) if p.starts_with("/api/staff/menus/") && p.ends_with("/ready") => {
                match parse_id(p, "/api/staff/menus/", "/ready") {
                    Some(id) => routes::catalog::handle_toggle_menu_ready(req, &db, id).await,
                    None => routes::auth::json_error(400, "ID menu tidak valid"),
                }
            }

            // Admin Dynamic Catalog CRUD
            (Method::Post, "/api/admin/categories") => {
                routes::catalog::handle_create_category(req, &db).await
            }
            (Method::Post, "/api/admin/menus") => routes::catalog::handle_create_menu(req, &db).await,
            (Method::Patch, p) if p.starts_with("/api/admin/menus/") => {
                match parse_id(p, "/api/admin/menus/", "") {
                    Some(id) => routes::catalog::handle_update_menu(req, &db, id).await,
                    None => routes::auth::json_error(400, "ID menu tidak valid"),
                }
            }
            (Method::Delete, p) if p.starts_with("/api/admin/menus/") => {
                match parse_id(p, "/api/admin/menus/", "") {
                    Some(id) => routes::catalog::handle_delete_menu(req, &db, id).await,
                    None => routes::auth::json_error(400, "ID menu tidak valid"),
                }
            }
            (Method::Post, "/api/admin/addons") => routes::catalog::handle_create_addon(req, &db).await,
            (Method::Patch, p) if p.starts_with("/api/admin/addons/") => {
                match parse_id(p, "/api/admin/addons/", "") {
                    Some(id) => routes::catalog::handle_update_addon(req, &db, id).await,
                    None => routes::auth::json_error(400, "ID add-on tidak valid"),
                }
            }
            (Method::Post, "/api/admin/batches") => routes::catalog::handle_create_batch(req, &db).await,
            (Method::Patch, p) if p.starts_with("/api/admin/batches/") => {
                match parse_id(p, "/api/admin/batches/", "") {
                    Some(id) => routes::catalog::handle_update_batch(req, &db, id).await,
                    None => routes::auth::json_error(400, "ID batch tidak valid"),
                }
            }
            (Method::Patch, "/api/admin/store-settings") => {
                routes::catalog::handle_update_store_settings(req, &db).await
            }

            _ => routes::auth::json_error(404, "Endpoint tidak ditemukan"),
        };
    }

    env.assets("ASSETS")?.fetch_request(req).await
}
