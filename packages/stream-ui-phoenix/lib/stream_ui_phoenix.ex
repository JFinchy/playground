defmodule StreamUiPhoenix do
  @moduledoc """
  The streamed UI renderer of `@techstore/stream-ui`, in Phoenix LiveView. That package's
  README is the contract.
  """
  alias StreamUiPhoenix.{JSON, Store}

  defdelegate new(), to: Store
  defdelegate push(store, chunk), to: Store
  defdelegate finish(store, how \\ :done), to: Store
  defdelegate reopen(store), to: Store
  defdelegate set_value(store, id, value), to: Store
  defdelegate press(store, id), to: Store
  defdelegate snapshot(store), to: Store
  defdelegate get_node(store, id), to: Store

  @doc """
  What a host's `handle_event/3` does with `"sui:press"` and `"sui:change"`: returns the store
  and the interaction to send on, or nil. The params come from the browser, so anything that
  does not fit is ignored.
  """
  @spec handle_event(Store.t(), String.t(), map()) :: {Store.t(), Store.interaction() | nil}
  def handle_event(store, "sui:press", %{"id" => id}) when is_binary(id),
    do: {store, press(store, id)}

  def handle_event(store, "sui:change", %{"id" => id, "value" => value})
      when is_binary(id) and is_binary(value) do
    case get_node(store, id) do
      %{type: :slider} -> change(store, id, number(value))
      %{type: :select, props: %{options: options}} -> change(store, id, offered(options, value))
      _ -> {store, nil}
    end
  end

  def handle_event(store, event, _) when event in ["sui:press", "sui:change"], do: {store, nil}

  defp change(store, id, value) do
    {store, _update, interaction} = set_value(store, id, value)
    {store, interaction}
  end

  defp number(text) do
    case JSON.decode(text) do
      {:ok, number} when is_number(number) -> number
      _ -> nil
    end
  end

  # A browser rewrites line ends and NUL in the option values it was sent. Find the one meant.
  defp offered(options, value) do
    if Enum.any?(options, &(&1.value == value)) do
      value
    else
      Enum.find_value(options, value, fn option ->
        if as_parsed(option.value) == as_parsed(value), do: option.value
      end)
    end
  end

  defp as_parsed(text),
    do: text |> String.replace(~r/\r\n?/, "\n") |> String.replace(<<0>>, "\uFFFD")
end
