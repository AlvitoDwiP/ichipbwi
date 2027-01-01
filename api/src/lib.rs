pub mod domain;

use worker::*;

#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> Result<Response> {
    let url = req.url()?;
    let path = url.path();

    if path == "/api/health" {
        return Response::from_json(&serde_json::json!({
            "ok": true,
            "service": "ichip-api"
        }));
    }

    if path.starts_with("/api/") {
        return Response::error("Not Found", 404);
    }

    env.assets("ASSETS")?.fetch_request(req).await
}
