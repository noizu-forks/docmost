defmodule DocmostMCP.OAuthTest do
  use ExUnit.Case, async: false

  import Plug.Conn
  import Plug.Test

  alias DocmostMCP.{Auth, HTTP, SessionJWT}
  alias DocmostMCP.OAuth.Store

  @opts HTTP.init(origins: :any)
  @base "https://wiki.example.com"
  @redirect "http://localhost:53682/callback"
  @verifier String.duplicate("a1b2c3d4e5", 5)

  setup do
    SessionJWT.assert_config()
    Application.put_env(:docmost_mcp, :public_url, @base)
    Store.reset()

    on_exit(fn ->
      Application.delete_env(:docmost_mcp, :app_secret)
      Application.delete_env(:docmost_mcp, :public_url)
    end)

    :ok
  end

  defp call(conn), do: HTTP.call(conn, @opts)
  defp body(conn), do: Jason.decode!(conn.resp_body)
  defp cookie, do: "authToken=" <> SessionJWT.session_token()
  defp challenge, do: Base.url_encode64(:crypto.hash(:sha256, @verifier), padding: false)

  defp register(uris \\ [@redirect]) do
    conn(:post, "/mcp/oauth/register", Jason.encode!(%{"redirect_uris" => uris, "client_name" => "Claude Code"}))
    |> put_req_header("content-type", "application/json")
    |> call()
  end

  defp client_id, do: register() |> body() |> Map.fetch!("client_id")

  defp authorize_query(cid, extra \\ %{}) do
    Map.merge(
      %{
        "response_type" => "code",
        "client_id" => cid,
        "redirect_uri" => @redirect,
        "code_challenge" => challenge(),
        "code_challenge_method" => "S256",
        "state" => "xyz"
      },
      extra
    )
  end

  defp get_authorize(params, with_cookie? \\ true) do
    c = conn(:get, "/mcp/oauth/authorize?" <> URI.encode_query(params))
    c = if with_cookie?, do: put_req_header(c, "cookie", cookie()), else: c
    call(c)
  end

  # Drives authorize -> consent -> allow and returns the authorization code.
  defp obtain_code(cid) do
    consent = get_authorize(authorize_query(cid))
    assert consent.status == 200
    [_, req] = Regex.run(~r/name="req" value="([^"]+)"/, consent.resp_body)

    allow =
      conn(:post, "/mcp/oauth/authorize", URI.encode_query(%{"req" => req, "decision" => "allow"}))
      |> put_req_header("content-type", "application/x-www-form-urlencoded")
      |> put_req_header("cookie", cookie())
      |> put_req_header("origin", @base)
      |> call()

    assert allow.status == 303
    [location] = get_resp_header(allow, "location")
    uri = URI.parse(location)
    assert uri.host == "localhost" and uri.port == 53682
    q = URI.decode_query(uri.query)
    assert q["state"] == "xyz"
    q["code"]
  end

  defp token_request(params) do
    conn(:post, "/mcp/oauth/token", URI.encode_query(params))
    |> put_req_header("content-type", "application/x-www-form-urlencoded")
    |> call()
  end

  defp exchange(cid, code, verifier \\ @verifier) do
    token_request(%{
      "grant_type" => "authorization_code",
      "code" => code,
      "client_id" => cid,
      "redirect_uri" => @redirect,
      "code_verifier" => verifier
    })
  end

  describe "metadata" do
    test "protected resource document (RFC 9728), including the /mcp path variant" do
      for path <- ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"] do
        conn = call(conn(:get, path))
        assert conn.status == 200

        assert %{"resource" => @base <> "/mcp", "authorization_servers" => [@base]} = body(conn)
      end
    end

    test "authorization server document (RFC 8414)" do
      doc = conn(:get, "/.well-known/oauth-authorization-server") |> call() |> body()

      assert doc["issuer"] == @base
      assert doc["authorization_endpoint"] == @base <> "/mcp/oauth/authorize"
      assert doc["token_endpoint"] == @base <> "/mcp/oauth/token"
      assert doc["registration_endpoint"] == @base <> "/mcp/oauth/register"
      assert doc["code_challenge_methods_supported"] == ["S256"]
      assert "refresh_token" in doc["grant_types_supported"]
    end

    test "falls back to forwarded headers when no public URL is configured" do
      Application.delete_env(:docmost_mcp, :public_url)

      doc =
        conn(:get, "/.well-known/oauth-protected-resource")
        |> put_req_header("x-forwarded-proto", "https")
        |> put_req_header("x-forwarded-host", "fwd.example.com")
        |> call()
        |> body()

      assert doc["resource"] == "https://fwd.example.com/mcp"
    end

    test "CORS preflight" do
      conn = call(conn(:options, "/mcp/oauth/token"))
      assert conn.status == 204
      assert get_resp_header(conn, "access-control-allow-origin") == ["*"]
    end
  end

  describe "401 challenge" do
    test "missing credentials point at the resource metadata" do
      conn = call(conn(:post, "/mcp", nil))
      assert conn.status == 401
      [header] = get_resp_header(conn, "www-authenticate")
      assert header =~ ~s(resource_metadata="#{@base}/.well-known/oauth-protected-resource/mcp")
      refute header =~ "invalid_token"
    end

    test "an invalid bearer adds error=invalid_token" do
      conn =
        conn(:post, "/mcp", nil)
        |> put_req_header("authorization", "Bearer garbage")
        |> call()

      assert conn.status == 401
      assert hd(get_resp_header(conn, "www-authenticate")) =~ ~s(error="invalid_token")
    end
  end

  describe "dynamic client registration" do
    test "registers loopback, https, and custom-scheme redirects" do
      conn = register(["http://localhost:1234/cb", "https://claude.ai/api/mcp/auth_callback", "claude://oauth/cb"])
      assert conn.status == 201
      assert %{"client_id" => cid, "token_endpoint_auth_method" => "none"} = body(conn)
      assert is_binary(cid)
    end

    test "accepts the callback shapes of Codex, Gemini and Grok CLIs (loopback IP/localhost, any port/path)" do
      uris = ["http://127.0.0.1:41234/callback", "http://localhost:50321/oauth/callback", "http://[::1]:7777/cb"]
      conn = register(uris)
      assert conn.status == 201
      cid = body(conn)["client_id"]

      # Different ephemeral port than registered still matches (RFC 8252).
      q = authorize_query(cid, %{"redirect_uri" => "http://127.0.0.1:55555/callback"})
      assert get_authorize(q).status == 200
    end

    test "rejects unsafe or malformed redirect URIs" do
      for bad <- [["javascript:alert(1)"], ["http://evil.example.com/cb"], ["https://x.com/cb#frag"], [], "nope"] do
        conn = register(bad)
        assert conn.status == 400
        assert body(conn)["error"] == "invalid_redirect_uri"
      end
    end
  end

  describe "authorize" do
    test "without a docmost session bounces to the SPA login with a return path" do
      conn = get_authorize(authorize_query(client_id()), false)
      assert conn.status == 302
      [location] = get_resp_header(conn, "location")
      assert String.starts_with?(location, "/login?redirect=")

      redirect = location |> URI.parse() |> Map.fetch!(:query) |> URI.decode_query() |> Map.fetch!("redirect")
      assert String.starts_with?(redirect, "/mcp-authorize?q=")
      # SPA safeRedirectPath rejects any "://" — the nested query must stay encoded.
      refute redirect =~ "://"
    end

    test "after login (from_login=1) with still no session shows an error instead of looping" do
      conn = get_authorize(authorize_query(client_id(), %{"from_login" => "1"}), false)
      assert conn.status == 400
      assert conn.resp_body =~ "Could not read your Docmost session"
    end

    test "with a session renders the consent page naming the user, hardened headers" do
      conn = get_authorize(authorize_query(client_id()))
      assert conn.status == 200
      assert conn.resp_body =~ "Claude Code"
      assert conn.resp_body =~ "user@example.com"
      assert get_resp_header(conn, "x-frame-options") == ["DENY"]
      assert hd(get_resp_header(conn, "content-security-policy")) =~ "frame-ancestors 'none'"
    end

    test "unknown client and mismatched redirect_uri show an error page, never redirect" do
      bad_client = get_authorize(authorize_query("forged"))
      assert bad_client.status == 400
      assert get_resp_header(bad_client, "location") == []

      bad_redirect = get_authorize(authorize_query(client_id(), %{"redirect_uri" => "http://evil.example.com/cb"}))
      assert bad_redirect.status == 400
      assert get_resp_header(bad_redirect, "location") == []
    end

    test "loopback redirect may use a different port than registered" do
      conn = get_authorize(authorize_query(client_id(), %{"redirect_uri" => "http://localhost:9999/callback"}))
      assert conn.status == 200
    end

    test "PKCE is mandatory and S256-only (errors redirect back with state)" do
      cid = client_id()

      for params <- [%{"code_challenge_method" => "plain"}, %{"code_challenge" => "short"}] do
        conn = get_authorize(authorize_query(cid, params))
        assert conn.status == 303
        [location] = get_resp_header(conn, "location")
        assert location =~ "error=invalid_request"
        assert location =~ "state=xyz"
      end
    end

    test "deny redirects with access_denied" do
      cid = client_id()
      consent = get_authorize(authorize_query(cid))
      [_, req] = Regex.run(~r/name="req" value="([^"]+)"/, consent.resp_body)

      deny =
        conn(:post, "/mcp/oauth/authorize", URI.encode_query(%{"req" => req, "decision" => "deny"}))
        |> put_req_header("content-type", "application/x-www-form-urlencoded")
        |> put_req_header("cookie", cookie())
        |> call()

      assert deny.status == 303
      assert hd(get_resp_header(deny, "location")) =~ "error=access_denied"
    end

    test "consent POST rejects a cross-origin submit and a different user's session" do
      cid = client_id()
      consent = get_authorize(authorize_query(cid))
      [_, req] = Regex.run(~r/name="req" value="([^"]+)"/, consent.resp_body)
      form = URI.encode_query(%{"req" => req, "decision" => "allow"})

      cross =
        conn(:post, "/mcp/oauth/authorize", form)
        |> put_req_header("content-type", "application/x-www-form-urlencoded")
        |> put_req_header("cookie", cookie())
        |> put_req_header("origin", "https://evil.example.com")
        |> call()

      assert cross.status == 400
      assert get_resp_header(cross, "location") == []

      other = "authToken=" <> SessionJWT.session_token(%{"sub" => "99999999-9999-9999-9999-999999999999"})

      other_user =
        conn(:post, "/mcp/oauth/authorize", form)
        |> put_req_header("content-type", "application/x-www-form-urlencoded")
        |> put_req_header("cookie", other)
        |> call()

      assert other_user.status == 400
      assert get_resp_header(other_user, "location") == []
    end

    test "consent POST accepts same-site browsers (trailing slash, Referer only, no Origin) and still rejects null/foreign" do
      cid = client_id()

      attempt = fn headers ->
        consent = get_authorize(authorize_query(cid))
        assert consent.status == 200
        [_, req] = Regex.run(~r/name="req" value="([^"]+)"/, consent.resp_body)

        conn(:post, "/mcp/oauth/authorize", URI.encode_query(%{"req" => req, "decision" => "allow"}))
        |> put_req_header("content-type", "application/x-www-form-urlencoded")
        |> put_req_header("cookie", cookie())
        |> then(fn c -> Enum.reduce(headers, c, fn {k, v}, acc -> put_req_header(acc, k, v) end) end)
        |> call()
      end

      # A raw string-compare against the public URL rejects the trailing-slash
      # form some browsers send; the parsed scheme+host check must accept it.
      for origin <- [@base, @base <> "/"] do
        resp = attempt.([{"origin", origin}])
        assert resp.status == 303, "same-site Origin #{inspect(origin)} must be accepted"
      end

      resp = attempt.([{"referer", @base <> "/mcp-authorize"}])
      assert resp.status == 303, "same-site Referer must be accepted"

      resp = attempt.([])
      assert resp.status == 303, "missing Origin/Referer falls back to the signed req token"

      # `Origin: null` (Safari ITP, cross-site redirect chains) is treated like
      # an absent header: the signed, user-bound req token is the CSRF guard.
      resp = attempt.([{"origin", "null"}])
      assert resp.status == 303, "Origin null falls back to the signed req token"

      resp = attempt.([{"origin", "https://evil.example.com"}])
      assert resp.status == 400
      assert get_resp_header(resp, "location") == []
      assert resp.resp_body =~ "Cross-origin request rejected."
    end
  end

  describe "token endpoint" do
    test "full flow: code -> access token accepted by the session verifier -> refresh" do
      cid = client_id()
      code = obtain_code(cid)

      resp = exchange(cid, code)
      assert resp.status == 200
      assert get_resp_header(resp, "cache-control") == ["no-store"]
      tokens = body(resp)
      assert tokens["token_type"] == "Bearer"
      assert tokens["expires_in"] == 3600

      # The access token is a docmost session JWT the unchanged verifier accepts.
      assert {:ok, claims} = Auth.verify_session_token(tokens["access_token"])
      assert claims["sub"] == "11111111-1111-1111-1111-111111111111"
      assert claims["type"] == "access" and claims["mcp"] == true
      refute Map.has_key?(claims, "sessionId")

      # ...and it opens /mcp through the real plug stack.
      mcp =
        conn(:post, "/mcp", nil)
        |> put_req_header("authorization", "Bearer " <> tokens["access_token"])
        |> put_req_header("content-type", "application/json")
        |> call()

      refute mcp.status == 401

      refreshed =
        token_request(%{
          "grant_type" => "refresh_token",
          "refresh_token" => tokens["refresh_token"],
          "client_id" => cid
        })

      assert refreshed.status == 200
      assert {:ok, _} = Auth.verify_session_token(body(refreshed)["access_token"])
    end

    test "authorization codes are single-use" do
      cid = client_id()
      code = obtain_code(cid)

      assert exchange(cid, code).status == 200
      second = exchange(cid, code)
      assert second.status == 400
      assert body(second)["error"] == "invalid_grant"
    end

    test "wrong PKCE verifier, wrong client, wrong redirect_uri are invalid_grant" do
      cid = client_id()

      assert body(exchange(cid, obtain_code(cid), String.duplicate("z", 50)))["error"] == "invalid_grant"
      assert body(exchange(client_id(), obtain_code(cid)))["error"] == "invalid_grant"

      bad_redirect =
        token_request(%{
          "grant_type" => "authorization_code",
          "code" => obtain_code(cid),
          "client_id" => cid,
          "redirect_uri" => "http://localhost:1/other",
          "code_verifier" => @verifier
        })

      assert body(bad_redirect)["error"] == "invalid_grant"
    end

    test "unsupported grant type and forged artifacts are rejected" do
      assert body(token_request(%{"grant_type" => "password"}))["error"] == "unsupported_grant_type"

      forged =
        token_request(%{"grant_type" => "refresh_token", "refresh_token" => SessionJWT.session_token(), "client_id" => "x"})

      assert forged.status == 400
      # An ordinary session JWT is not a refresh token (typ confusion).
      assert body(forged)["error"] == "invalid_grant"
    end

    test "revoked refresh tokens stop working" do
      cid = client_id()
      tokens = exchange(cid, obtain_code(cid)) |> body()

      revoke =
        conn(:post, "/mcp/oauth/revoke", URI.encode_query(%{"token" => tokens["refresh_token"]}))
        |> put_req_header("content-type", "application/x-www-form-urlencoded")
        |> call()

      assert revoke.status == 200

      again = token_request(%{"grant_type" => "refresh_token", "refresh_token" => tokens["refresh_token"], "client_id" => cid})
      assert body(again)["error"] == "invalid_grant"
    end

    test "a token minted under a different APP_SECRET is rejected" do
      cid = client_id()
      tokens = exchange(cid, obtain_code(cid)) |> body()
      SessionJWT.assert_config("rotated-secret")

      assert {:error, :invalid} = Auth.verify_session_token(tokens["access_token"])

      refreshed =
        token_request(%{"grant_type" => "refresh_token", "refresh_token" => tokens["refresh_token"], "client_id" => cid})

      assert refreshed.status == 400
    end
  end
end
