defmodule DocmostMCP.OAuth.Token do
  @moduledoc """
  Stateless signed artifacts for the MCP OAuth flow (HS256 JWTs).

  Two signing keys, both derived from / equal to docmost's `APP_SECRET`:

    * **internal key** — `HMAC-SHA256(APP_SECRET, "docmost-mcp-oauth-v1")`.
      Signs everything that never leaves the OAuth dance's own endpoints:
      registered `client_id`s (`mcp_client`), consent request tokens
      (`mcp_req`), authorization codes (`mcp_code`) and refresh tokens
      (`mcp_refresh`). Each carries a `typ` claim and is only accepted where
      that exact `typ` is expected, so one kind can never be replayed as
      another.
    * **docmost key** — `APP_SECRET` itself. Signs the *access token*, which is
      deliberately a normal docmost session JWT (`type: "access"`, no
      `sessionId`) plus `"mcp": true`, so the existing `SessionPlug` and
      docmost's own passport-jwt strategy accept it unchanged.
  """

  alias DocmostMCP.Config

  @key_label "docmost-mcp-oauth-v1"

  @type typ :: String.t()

  @doc "Sign `claims` (map, string keys) with the internal key, stamping `typ` and `exp`."
  @spec sign(typ(), map(), pos_integer()) :: {:ok, String.t()} | {:error, :unconfigured}
  def sign(typ, claims, ttl_seconds) do
    with {:ok, jwk} <- internal_jwk() do
      {:ok, compact(jwk, stamp(claims, typ, ttl_seconds))}
    end
  end

  @doc "Verify an internal artifact of the expected `typ`; returns its claims."
  @spec verify(String.t() | nil, typ()) ::
          {:ok, map()} | {:error, :invalid | :expired | :unconfigured}
  def verify(token, typ) when is_binary(token) do
    with {:ok, jwk} <- internal_jwk(),
         {:ok, fields} <- verify_with(jwk, token),
         :ok <- check_typ(fields, typ),
         :ok <- check_exp(fields) do
      {:ok, fields}
    end
  end

  def verify(_, _), do: {:error, :invalid}

  @doc """
  Mint a docmost-compatible access JWT for the user identified by `claims`
  (`sub`, `email`, `workspaceId`). Signed with `APP_SECRET`.
  """
  @spec mint_access(map(), pos_integer()) :: {:ok, String.t()} | {:error, :unconfigured}
  def mint_access(%{"sub" => sub, "workspaceId" => ws} = claims, ttl_seconds) do
    with {:ok, jwk} <- app_jwk() do
      payload = %{
        "sub" => sub,
        "email" => claims["email"],
        "workspaceId" => ws,
        "type" => "access",
        "mcp" => true,
        "iat" => now(),
        "exp" => now() + ttl_seconds
      }

      {:ok, compact(jwk, payload)}
    end
  end

  @doc "Random unique id for single-use artifacts."
  def jti, do: Base.url_encode64(:crypto.strong_rand_bytes(18), padding: false)

  def now, do: System.os_time(:second)

  # ── internals ──────────────────────────────────────────────────────────────

  defp stamp(claims, typ, ttl) do
    claims
    |> Map.put("typ", typ)
    |> Map.put_new("jti", jti())
    |> Map.put("iat", now())
    |> Map.put("exp", now() + ttl)
  end

  defp compact(jwk, payload) do
    {_, token} =
      JOSE.JWT.sign(jwk, %{"alg" => "HS256"}, payload)
      |> JOSE.JWS.compact()

    token
  end

  defp verify_with(jwk, token) do
    case JOSE.JWT.verify_strict(jwk, ["HS256"], token) do
      {true, %JOSE.JWT{fields: fields}, _} -> {:ok, fields}
      _ -> {:error, :invalid}
    end
  rescue
    _ -> {:error, :invalid}
  end

  defp check_typ(%{"typ" => typ}, typ), do: :ok
  defp check_typ(_, _), do: {:error, :invalid}

  defp check_exp(%{"exp" => exp}) when is_integer(exp) do
    if exp < now(), do: {:error, :expired}, else: :ok
  end

  defp check_exp(_), do: {:error, :invalid}

  defp internal_jwk do
    case Config.app_secret() do
      secret when is_binary(secret) and secret != "" ->
        {:ok, JOSE.JWK.from_oct(:crypto.mac(:hmac, :sha256, secret, @key_label))}

      _ ->
        {:error, :unconfigured}
    end
  end

  defp app_jwk do
    case Config.app_secret() do
      secret when is_binary(secret) and secret != "" -> {:ok, JOSE.JWK.from_oct(secret)}
      _ -> {:error, :unconfigured}
    end
  end
end
