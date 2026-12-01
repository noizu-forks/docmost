defmodule DocmostMCP.OAuth do
  @moduledoc """
  OAuth 2.1 authorization server + RFC 9728 protected-resource metadata for the
  `/mcp` endpoint, so MCP clients (`claude mcp add --transport http ...`) sign
  in through the browser instead of being handed a pasted token.

  Follows the MCP authorization spec (2025-06-18) and mirrors the reference
  implementation in `therobotremembers` (`OAuth.Urls` / `OAuthController`):

      GET  /.well-known/oauth-protected-resource[/mcp]   RFC 9728
      GET  /.well-known/oauth-authorization-server       RFC 8414
      POST /mcp/oauth/register                           RFC 7591 (dynamic client registration)
      GET  /mcp/oauth/authorize                          code flow, PKCE S256 only
      POST /mcp/oauth/authorize                          consent decision
      POST /mcp/oauth/token                              authorization_code + refresh_token
      POST /mcp/oauth/revoke                             RFC 7009

  The authorization server lives in the sidecar (not the Nest server) because
  the sidecar already holds `APP_SECRET` and verifies docmost session JWTs;
  this keeps the fork's "new code in new paths, no upstream edits" rule. All
  OAuth endpoints sit under `/mcp/oauth/*` so the existing `/mcp` ingress
  route already reaches them (only the two `/.well-known/` documents need an
  extra ingress path).

  ## Stateless design

  There is no database. `client_id`s, consent request tokens, authorization
  codes and refresh tokens are signed JWTs (`DocmostMCP.OAuth.Token`); the one
  piece of mutable state is `DocmostMCP.OAuth.Store`, an in-memory denylist
  that makes codes single-use and records revoked refresh tokens.

  ## Identity

  `/authorize` reuses the user's docmost login: it reads the `authToken`
  cookie (same origin as the docmost UI). Without a valid session the browser
  is bounced to docmost's own `/login?redirect=...` and returned afterwards via
  the client's `/mcp-authorize` bridge route. The consent step names the
  signed-in user. The issued **access token is a docmost session JWT**
  (`type: "access"`, 1 h, no `sessionId`) so the unchanged `SessionPlug`
  accepts it and every downstream REST call runs as that user under docmost's
  own permission checks.
  """

  @behaviour Plug
  import Plug.Conn

  alias DocmostMCP.{Auth, Config}
  alias DocmostMCP.OAuth.{Store, Token}

  @access_ttl 3_600
  @refresh_ttl 30 * 86_400
  @code_ttl 60
  @request_ttl 600
  @client_ttl 365 * 86_400
  @scope "mcp"

  @blocked_schemes ~w(javascript data vbscript file about blob)
  @loopback_hosts ~w(localhost 127.0.0.1 ::1 [::1])

  @impl Plug
  def init(opts), do: opts

  @doc "True when `path_info` addresses an OAuth/metadata route handled here."
  def handles?([".well-known", "oauth-protected-resource" | _]), do: true
  def handles?([".well-known", "oauth-authorization-server" | _]), do: true
  def handles?(["mcp", "oauth", _]), do: true
  def handles?(_), do: false

  @doc "Absolute URL of the protected-resource metadata document (for `WWW-Authenticate`)."
  def resource_metadata_url(conn), do: public_url(conn) <> "/.well-known/oauth-protected-resource/mcp"

  @impl Plug
  def call(%{method: "OPTIONS"} = conn, _opts) do
    conn
    |> cors()
    |> put_resp_header("access-control-allow-methods", "GET, POST, OPTIONS")
    |> put_resp_header("access-control-allow-headers", "authorization, content-type, mcp-protocol-version")
    |> put_resp_header("access-control-max-age", "600")
    |> send_resp(204, "")
  end

  def call(%{method: "GET", path_info: [".well-known", "oauth-protected-resource" | _]} = conn, _) do
    json(conn, 200, protected_resource_document(conn))
  end

  def call(%{method: "GET", path_info: [".well-known", "oauth-authorization-server" | _]} = conn, _) do
    json(conn, 200, authorization_server_document(conn))
  end

  def call(%{path_info: ["mcp", "oauth", action]} = conn, _opts) do
    conn = parse(conn)

    case {conn.method, action} do
      {"POST", "register"} -> register(conn)
      {"GET", "authorize"} -> authorize(conn)
      {"POST", "authorize"} -> decide(conn)
      {"POST", "token"} -> token(conn)
      {"POST", "revoke"} -> revoke(conn)
      _ -> json(conn, 405, %{"error" => "method_not_allowed"})
    end
  end

  def call(conn, _opts), do: json(conn, 404, %{"error" => "not_found"})

  # ── metadata ───────────────────────────────────────────────────────────────

  @doc false
  def protected_resource_document(conn) do
    base = public_url(conn)

    %{
      "resource" => base <> "/mcp",
      "authorization_servers" => [base],
      "scopes_supported" => [@scope],
      "bearer_methods_supported" => ["header"],
      "resource_name" => "Docmost MCP"
    }
  end

  @doc false
  def authorization_server_document(conn) do
    base = public_url(conn)

    %{
      "issuer" => base,
      "authorization_endpoint" => base <> "/mcp/oauth/authorize",
      "token_endpoint" => base <> "/mcp/oauth/token",
      "registration_endpoint" => base <> "/mcp/oauth/register",
      "revocation_endpoint" => base <> "/mcp/oauth/revoke",
      "response_types_supported" => ["code"],
      "grant_types_supported" => ["authorization_code", "refresh_token"],
      "code_challenge_methods_supported" => ["S256"],
      "token_endpoint_auth_methods_supported" => ["none"],
      "revocation_endpoint_auth_methods_supported" => ["none"],
      "scopes_supported" => [@scope]
    }
  end

  # ── RFC 7591 dynamic client registration ──────────────────────────────────

  defp register(conn) do
    params = conn.params
    uris = params["redirect_uris"]
    name = params["client_name"] |> to_string() |> String.slice(0, 80)

    cond do
      not is_list(uris) or uris == [] or length(uris) > 5 ->
        oauth_error(conn, 400, "invalid_redirect_uri", "redirect_uris must be a list of 1-5 URIs")

      not Enum.all?(uris, &valid_redirect_uri?/1) ->
        oauth_error(conn, 400, "invalid_redirect_uri", "redirect URI must be https, loopback http, or a custom scheme")

      true ->
        name = if name == "", do: "MCP client", else: name

        case Token.sign("mcp_client", %{"uris" => uris, "name" => name}, @client_ttl) do
          {:ok, client_id} ->
            conn
            |> cors()
            |> put_resp_header("cache-control", "no-store")
            |> json(201, %{
              "client_id" => client_id,
              "client_name" => name,
              "redirect_uris" => uris,
              "grant_types" => ["authorization_code", "refresh_token"],
              "response_types" => ["code"],
              "token_endpoint_auth_method" => "none",
              "client_id_issued_at" => Token.now()
            })

          {:error, _} ->
            oauth_error(conn, 500, "server_error", "server is missing DOCMOST_APP_SECRET")
        end
    end
  end

  # ── authorization endpoint ────────────────────────────────────────────────

  defp authorize(conn) do
    conn = fetch_query_params(conn)
    q = conn.query_params

    with {:ok, client} <- fetch_client(q["client_id"]),
         {:ok, redirect_uri} <- match_redirect(client, q["redirect_uri"]) do
      state = q["state"]

      cond do
        q["response_type"] != "code" ->
          redirect_error(conn, redirect_uri, "unsupported_response_type", state)

        q["code_challenge_method"] != "S256" or not valid_challenge?(q["code_challenge"]) ->
          redirect_error(conn, redirect_uri, "invalid_request", state, "PKCE S256 code_challenge required")

        true ->
          case session(conn) do
            {:ok, claims} ->
              consent_page(conn, client, claims, %{
                "cid" => q["client_id"],
                "ru" => redirect_uri,
                "cc" => q["code_challenge"],
                "st" => state
              })

            :none ->
              if q["from_login"] == "1" do
                error_page(conn, "Could not read your Docmost session. Sign in to Docmost and try connecting again.")
              else
                bounce_to_login(conn)
              end
          end
      end
    else
      {:error, msg} -> error_page(conn, msg)
    end
  end

  defp decide(conn) do
    with :ok <- check_origin(conn),
         {:ok, req} <- Token.verify(conn.params["req"], "mcp_req"),
         {:ok, claims} <- session_or(conn, "Your Docmost session has ended. Sign in and try again."),
         true <- claims["sub"] == req["sub"] or {:error, "This request belongs to a different Docmost user."} do
      state = req["st"]

      case conn.params["decision"] do
        "allow" ->
          code_claims = %{
            "sub" => claims["sub"],
            "email" => claims["email"],
            "workspaceId" => claims["workspaceId"],
            "cid" => req["cid"],
            "ru" => req["ru"],
            "cc" => req["cc"]
          }

          {:ok, code} = Token.sign("mcp_code", code_claims, @code_ttl)
          redirect_to(conn, req["ru"], [{"code", code}, {"state", state}])

        _ ->
          redirect_error(conn, req["ru"], "access_denied", state)
      end
    else
      {:error, msg} when is_binary(msg) -> error_page(conn, msg)
      {:error, _} -> error_page(conn, "This consent request is invalid or has expired. Start the connection again from your MCP client.")
      false -> error_page(conn, "Request rejected.")
    end
  end

  # Same-site check for the consent POST (a plain HTML form submit, so no CORS
  # preflight applies). Browsers do not always send `Origin` on a same-site form
  # post, and privacy settings often strip `Referer`, so neither header alone is
  # a reliable signal; the real anti-CSRF guard is the signed `req` token, which
  # is bound to the session user (`claims["sub"] == req["sub"]` in `decide/1`).
  # A header that IS present must be same-site (host AND scheme must match the
  # configured public URL); absent headers are allowed and rely on the token.
  defp check_origin(conn) do
    with :ok <- check_header(conn, "origin"),
         :ok <- check_header(conn, "referer") do
      :ok
    end
  end

  defp check_header(conn, name) do
    case get_req_header(conn, name) do
      [] ->
        :ok

      ["null" | _] ->
        # Privacy-restricted browsers (Safari ITP) and cross-site redirect
        # chains send `Origin: null` even on a same-site form POST. Treat it
        # like an absent header: the signed, user-bound `req` token is the
        # anti-CSRF guard, so this is safe.
        :ok

      [value | _] ->
        %URI{host: host, scheme: scheme} = URI.parse(value)
        expected = URI.parse(public_url(conn))

        if host == expected.host and scheme == expected.scheme do
          :ok
        else
          {:error, "Cross-origin request rejected."}
        end
    end
  end

  defp session_or(conn, msg) do
    case session(conn) do
      {:ok, claims} -> {:ok, claims}
      :none -> {:error, msg}
    end
  end

  defp session(conn) do
    with header when is_binary(header) <- conn |> get_req_header("cookie") |> List.first(),
         token when is_binary(token) and token != "" <- Plug.Conn.Cookies.decode(header)["authToken"],
         {:ok, claims} <- Auth.verify_session_token(token) do
      {:ok, claims}
    else
      _ -> :none
    end
  end

  defp bounce_to_login(conn) do
    # After sign-in the SPA navigates to `/mcp-authorize` (client route), which
    # does a full-page load of the authorize URL — SPA routing alone would
    # never reach this server.
    inner = "/mcp-authorize?q=" <> URI.encode_www_form(conn.query_string)
    location = "/login?redirect=" <> URI.encode_www_form(inner)

    conn
    |> put_resp_header("location", location)
    |> put_resp_header("cache-control", "no-store")
    |> send_resp(302, "")
  end

  defp consent_page(conn, client, claims, req) do
    {:ok, request_token} =
      Token.sign("mcp_req", Map.put(req, "sub", claims["sub"]), @request_ttl)

    name = esc(client["name"])
    email = esc(claims["email"] || claims["sub"])
    host = esc(redirect_host(req["ru"]))

    html(conn, 200, """
    <h1>Connect #{name} to Docmost?</h1>
    <p><strong>#{name}</strong> is asking to read and edit your Docmost workspace as <strong>#{email}</strong>.</p>
    <p class="muted">It will have the same access you do (including page edits when writes are enabled). After you approve, you are sent back to <code>#{host}</code>.</p>
    <form method="post" action="/mcp/oauth/authorize">
      <input type="hidden" name="req" value="#{esc(request_token)}">
      <button type="submit" name="decision" value="allow" class="primary">Allow</button>
      <button type="submit" name="decision" value="deny">Deny</button>
    </form>
    <p class="muted">Not you? Sign out of Docmost first, then retry from your MCP client.</p>
    """)
  end

  # ── token endpoint ────────────────────────────────────────────────────────

  defp token(conn) do
    conn = conn |> cors() |> put_resp_header("cache-control", "no-store") |> put_resp_header("pragma", "no-cache")
    p = conn.params

    case p["grant_type"] do
      "authorization_code" -> grant_code(conn, p)
      "refresh_token" -> grant_refresh(conn, p)
      _ -> oauth_error(conn, 400, "unsupported_grant_type", "authorization_code and refresh_token are supported")
    end
  end

  defp grant_code(conn, p) do
    with {:ok, code} <- Token.verify(p["code"], "mcp_code"),
         :ok <- Store.spend(code["jti"], code["exp"]),
         true <- code["cid"] == p["client_id"],
         true <- code["ru"] == p["redirect_uri"],
         :ok <- verify_pkce(p["code_verifier"], code["cc"]) do
      issue(conn, code)
    else
      _ -> oauth_error(conn, 400, "invalid_grant", "authorization code is invalid, expired, or already used")
    end
  end

  # Refresh tokens are sliding (a fresh 30 d token with every refresh) and are
  # NOT single-use: parallel MCP sessions of one client may refresh at once, and
  # rejecting the loser would force a needless re-login. Revocation (`/revoke`)
  # is honoured via the store.
  defp grant_refresh(conn, p) do
    with {:ok, refresh} <- Token.verify(p["refresh_token"], "mcp_refresh"),
         false <- Store.spent?(refresh["jti"]),
         true <- refresh["cid"] == p["client_id"] do
      issue(conn, refresh)
    else
      _ -> oauth_error(conn, 400, "invalid_grant", "refresh token is invalid, expired, or revoked")
    end
  end

  defp issue(conn, %{"cid" => cid} = who) do
    identity = Map.take(who, ["sub", "email", "workspaceId"])

    with {:ok, access} <- Token.mint_access(identity, @access_ttl),
         {:ok, refresh} <- Token.sign("mcp_refresh", Map.put(identity, "cid", cid), @refresh_ttl) do
      json(conn, 200, %{
        "access_token" => access,
        "token_type" => "Bearer",
        "expires_in" => @access_ttl,
        "refresh_token" => refresh,
        "scope" => @scope
      })
    else
      _ -> oauth_error(conn, 500, "server_error", "token issuance failed")
    end
  end

  defp revoke(conn) do
    conn = cors(conn)

    with {:ok, claims} <- Token.verify(conn.params["token"], "mcp_refresh") do
      Store.spend(claims["jti"], claims["exp"])
    end

    # RFC 7009: always 200, even for unknown tokens.
    json(conn, 200, %{})
  end

  # ── helpers ────────────────────────────────────────────────────────────────

  @doc false
  def verify_pkce(verifier, challenge) when is_binary(verifier) and is_binary(challenge) do
    if byte_size(verifier) in 43..128 do
      expected = Base.url_encode64(:crypto.hash(:sha256, verifier), padding: false)
      if Plug.Crypto.secure_compare(expected, challenge), do: :ok, else: {:error, :invalid_grant}
    else
      {:error, :invalid_grant}
    end
  end

  def verify_pkce(_, _), do: {:error, :invalid_grant}

  defp valid_challenge?(c), do: is_binary(c) and byte_size(c) in 43..128

  defp fetch_client(client_id) do
    case Token.verify(client_id, "mcp_client") do
      {:ok, client} -> {:ok, client}
      _ -> {:error, "Unknown or expired client. Remove and re-add the MCP server in your client."}
    end
  end

  defp match_redirect(%{"uris" => uris}, requested) when is_binary(requested) do
    cond do
      requested in uris -> {:ok, requested}
      Enum.any?(uris, &loopback_match?(&1, requested)) -> {:ok, requested}
      true -> {:error, "redirect_uri does not match the client registration."}
    end
  end

  defp match_redirect(_, _), do: {:error, "redirect_uri is required."}

  # RFC 8252 §7.3: loopback redirects may vary the port.
  defp loopback_match?(registered, requested) do
    r = URI.parse(registered)
    q = URI.parse(requested)

    r.scheme == "http" and q.scheme == "http" and r.host in @loopback_hosts and
      q.host == r.host and (r.path || "/") == (q.path || "/") and is_nil(q.fragment)
  end

  @doc false
  def valid_redirect_uri?(uri) when is_binary(uri) and byte_size(uri) <= 512 do
    case URI.parse(uri) do
      %URI{scheme: nil} -> false
      %URI{fragment: f} when not is_nil(f) -> false
      %URI{scheme: "https", host: h} -> is_binary(h) and h != ""
      %URI{scheme: "http", host: h} -> h in @loopback_hosts
      %URI{scheme: s} -> s not in @blocked_schemes and Regex.match?(~r/^[a-z][a-z0-9+.\-]*$/, s) and s != "http"
    end
  end

  def valid_redirect_uri?(_), do: false

  defp redirect_host(uri) do
    case URI.parse(uri) do
      %URI{host: h} when is_binary(h) and h != "" -> h
      %URI{scheme: s} -> s <> " app"
    end
  end

  defp redirect_to(conn, uri, params) do
    params = for {k, v} <- params, is_binary(v) and v != "", do: {k, v}
    sep = if String.contains?(uri, "?"), do: "&", else: "?"

    conn
    |> put_resp_header("location", uri <> sep <> URI.encode_query(params))
    |> put_resp_header("cache-control", "no-store")
    |> send_resp(303, "")
  end

  defp redirect_error(conn, uri, error, state, desc \\ nil) do
    redirect_to(conn, uri, [{"error", error}, {"error_description", desc}, {"state", state}])
  end

  defp oauth_error(conn, status, error, desc) do
    json(conn, status, %{"error" => error, "error_description" => desc})
  end

  defp parse(conn) do
    Plug.Parsers.call(
      conn,
      Plug.Parsers.init(parsers: [:urlencoded, :json], json_decoder: Jason, length: 16_384, pass: ["*/*"])
    )
    |> then(fn c ->
      if match?(%Plug.Conn.Unfetched{}, c.params), do: %{c | params: %{}}, else: c
    end)
  rescue
    _ -> %{conn | params: %{}}
  end

  defp cors(conn), do: put_resp_header(conn, "access-control-allow-origin", "*")

  defp json(conn, status, body) do
    conn
    |> then(fn c -> if status == 404 or status == 405, do: c, else: cors(c) end)
    |> put_resp_content_type("application/json")
    |> send_resp(status, Jason.encode!(body))
  end

  defp html(conn, status, inner) do
    page = """
    <!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Docmost - connect an MCP client</title>
    <style>
    body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1rem;color:#1f2328}
    h1{font-size:1.4rem} .muted{color:#656d76;font-size:.9rem}
    button{font:inherit;padding:.5rem 1.2rem;margin:.25rem .5rem .25rem 0;border:1px solid #d0d7de;border-radius:6px;background:#f6f8fa;cursor:pointer}
    button.primary{background:#1f6feb;border-color:#1f6feb;color:#fff} code{background:#f6f8fa;padding:0 .25rem}
    </style></head><body>#{inner}</body></html>
    """

    conn
    |> put_resp_content_type("text/html")
    |> put_resp_header("cache-control", "no-store")
    |> put_resp_header("x-frame-options", "DENY")
    |> put_resp_header("referrer-policy", "no-referrer")
    |> put_resp_header(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
    )
    |> send_resp(status, page)
  end

  defp error_page(conn, message) do
    html(conn, 400, "<h1>Could not connect</h1><p>#{esc(message)}</p>")
  end

  defp esc(nil), do: ""
  defp esc(s), do: s |> to_string() |> Plug.HTML.html_escape()

  @doc false
  def public_url(conn) do
    case Config.public_url() do
      nil ->
        scheme = first_header(conn, "x-forwarded-proto") || to_string(conn.scheme)
        host = first_header(conn, "x-forwarded-host") || first_header(conn, "host") || "localhost"
        scheme <> "://" <> host

      url ->
        url
    end
  end

  defp first_header(conn, name) do
    case get_req_header(conn, name) do
      [v | _] -> v |> String.split(",") |> hd() |> String.trim()
      _ -> nil
    end
  end
end
