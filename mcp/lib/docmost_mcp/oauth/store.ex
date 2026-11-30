defmodule DocmostMCP.OAuth.Store do
  @moduledoc """
  In-memory denylist of spent/revoked artifact ids (`jti`), used to make
  authorization codes single-use and to rotate/revoke refresh tokens.

  Everything else in the OAuth flow is stateless (signed tokens), so this is
  the only mutable state. It is deliberately not persisted: a sidecar restart
  forgets spent ids, which only matters inside the artifact's own lifetime
  (codes live 60 s; a refresh token revoked before a restart becomes usable
  again until its 30-day expiry — revoke by rotating `APP_SECRET` for a hard
  kill). Entries are swept once their own expiry has passed.
  """

  use GenServer

  @table __MODULE__
  @sweep_ms 60_000

  def start_link(_opts), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @doc "Atomically mark `jti` spent until `exp` (unix seconds). `:ok` the first time, `:error` if already spent."
  @spec spend(String.t(), integer()) :: :ok | :error
  def spend(jti, exp) when is_binary(jti) and is_integer(exp) do
    ensure_table()
    if :ets.insert_new(@table, {jti, exp}), do: :ok, else: :error
  end

  @doc "True when `jti` has been spent/revoked."
  @spec spent?(String.t()) :: boolean()
  def spent?(jti) when is_binary(jti) do
    ensure_table()
    :ets.member(@table, jti)
  end

  @doc "Test helper."
  def reset do
    ensure_table()
    :ets.delete_all_objects(@table)
  end

  @impl GenServer
  def init(_) do
    ensure_table()
    Process.send_after(self(), :sweep, @sweep_ms)
    {:ok, nil}
  end

  @impl GenServer
  def handle_info(:sweep, state) do
    now = System.os_time(:second)
    :ets.select_delete(@table, [{{:_, :"$1"}, [{:<, :"$1", now}], [true]}])
    Process.send_after(self(), :sweep, @sweep_ms)
    {:noreply, state}
  end

  # The table is owned by the GenServer in production; tests (which start no
  # application tree for this module) create it lazily from the caller.
  defp ensure_table do
    if :ets.whereis(@table) == :undefined do
      try do
        :ets.new(@table, [:named_table, :public, :set, read_concurrency: true])
      rescue
        ArgumentError -> :ok
      end
    end

    :ok
  end
end
