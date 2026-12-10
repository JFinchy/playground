defmodule TechstoreWeb.ShopLive do
  use TechstoreWeb, :live_view

  alias Techstore.Catalog

  @initial_timer 300
  @valid_promos %{
    "SAVE10" => {:percent, 10},
    "MINUS20" => {:flat, 20}
  }

  def mount(%{"add" => id}, _session, socket) do
    socket = mount_base(socket)
    product = Enum.find(socket.assigns.products, &(&1.id == id))

    if product do
      cart_items = add_item(socket.assigns.cart_items, product)
      seconds = if socket.assigns.seconds_remaining == nil do
        schedule_tick()
        @initial_timer
      else
        socket.assigns.seconds_remaining
      end

      {:ok,
       socket
       |> assign(:cart_items, cart_items)
       |> assign(:seconds_remaining, seconds)
       |> assign(:cart_open, true)}
    else
      {:ok, socket}
    end
  end

  def mount(_params, _session, socket) do
    {:ok, mount_base(socket)}
  end

  defp mount_base(socket) do
    products = Catalog.list_products()

    socket
    |> assign(:products, products)
    |> assign(:cart_items, [])
    |> assign(:cart_open, false)
    |> assign(:promo_code, nil)
    |> assign(:promo_input, "")
    |> assign(:promo_status, :idle)
    |> assign(:discount, 0.0)
    |> assign(:seconds_remaining, nil)
    |> assign(:render_count, 0)
  end

  def handle_event("add_to_cart", %{"id" => id}, socket) do
    product = Enum.find(socket.assigns.products, &(&1.id == id))
    cart_items = add_item(socket.assigns.cart_items, product)

    seconds =
      if socket.assigns.seconds_remaining == nil and length(cart_items) > 0 do
        schedule_tick()
        @initial_timer
      else
        socket.assigns.seconds_remaining
      end

    {:noreply,
     socket
     |> assign(:cart_items, cart_items)
     |> assign(:seconds_remaining, seconds)
     |> assign(:cart_open, true)}
  end

  def handle_event("remove_from_cart", %{"id" => id}, socket) do
    cart_items = Enum.reject(socket.assigns.cart_items, &(&1.product.id == id))
    {:noreply, assign(socket, :cart_items, cart_items)}
  end

  def handle_event("open_cart", _params, socket) do
    {:noreply, assign(socket, :cart_open, true)}
  end

  def handle_event("close_cart", _params, socket) do
    {:noreply, assign(socket, :cart_open, false)}
  end

  def handle_event("clear_cart", _params, socket) do
    {:noreply,
     socket
     |> assign(:cart_items, [])
     |> assign(:promo_code, nil)
     |> assign(:promo_input, "")
     |> assign(:promo_status, :idle)
     |> assign(:discount, 0.0)
     |> assign(:seconds_remaining, nil)}
  end

  def handle_event("set_promo_input", %{"value" => value}, socket) do
    {:noreply, assign(socket, :promo_input, value)}
  end

  def handle_event("apply_promo", _params, socket) do
    code = String.upcase(socket.assigns.promo_input)
    me = self()
    total = cart_total(socket.assigns.cart_items)

    Task.start(fn ->
      Process.sleep(1000)
      result =
        case Map.get(@valid_promos, code) do
          {:percent, pct} -> {:ok, code, total * pct / 100}
          {:flat, amount} -> {:ok, code, min(amount * 1.0, total)}
          nil -> :error
        end

      send(me, {:promo_result, result})
    end)

    {:noreply, assign(socket, :promo_status, :validating)}
  end

  def handle_event("reset_promo", _params, socket) do
    {:noreply,
     socket
     |> assign(:promo_code, nil)
     |> assign(:promo_input, "")
     |> assign(:promo_status, :idle)
     |> assign(:discount, 0.0)}
  end

  def handle_info({:promo_result, {:ok, code, discount}}, socket) do
    {:noreply,
     socket
     |> assign(:promo_code, code)
     |> assign(:discount, discount)
     |> assign(:promo_status, :valid)}
  end

  def handle_info({:promo_result, :error}, socket) do
    {:noreply, assign(socket, :promo_status, :invalid)}
  end

  def handle_info(:tick, socket) do
    case socket.assigns.seconds_remaining do
      nil ->
        {:noreply, socket}

      0 ->
        {:noreply,
         socket
         |> assign(:cart_items, [])
         |> assign(:promo_code, nil)
         |> assign(:promo_input, "")
         |> assign(:promo_status, :idle)
         |> assign(:discount, 0.0)
         |> assign(:seconds_remaining, nil)}

      n ->
        schedule_tick()
        {:noreply, assign(socket, :seconds_remaining, n - 1)}
    end
  end

  defp schedule_tick, do: Process.send_after(self(), :tick, 1000)

  defp add_item(items, product) do
    case Enum.find_index(items, &(&1.product.id == product.id)) do
      nil ->
        items ++ [%{product: product, quantity: 1}]

      idx ->
        List.update_at(items, idx, &%{&1 | quantity: &1.quantity + 1})
    end
  end

  defp cart_total(items) do
    Enum.reduce(items, 0.0, fn %{product: p, quantity: q}, acc -> acc + p.price * q end)
  end

  defp cart_count(items) do
    Enum.reduce(items, 0, fn %{quantity: q}, acc -> acc + q end)
  end

  defp format_time(seconds) do
    m = div(seconds, 60)
    s = rem(seconds, 60)
    "#{m}:#{String.pad_leading(Integer.to_string(s), 2, "0")}"
  end

  # Same as the JS frontends' `${product.price}`: 107 -> "107", 107.5 -> "107.5".
  defp format_price(price) when is_float(price) do
    if price == Float.round(price), do: Integer.to_string(trunc(price)), else: :erlang.float_to_binary(price, [:short])
  end

  defp format_price(price), do: to_string(price)

  def render(assigns) do
    ~H"""
    <div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      <%!-- Header --%>
      <header id="header" class="bg-white border-b sticky top-0 z-10 transition-colors duration-300">
        <div class="container mx-auto px-4 h-16 flex justify-between items-center">
          <div class="flex items-center gap-8">
            <h1 class="text-xl font-black tracking-tight text-blue-600">
              TechStore <span class="font-light text-gray-400">Phoenix</span>
            </h1>
            <nav class="hidden md:flex gap-4">
              <.link navigate={~p"/"} class="text-sm font-medium text-gray-600 hover:text-blue-600">
                Shop
              </.link>
              <.link navigate={~p"/lab"} class="text-sm font-medium text-gray-600 hover:text-blue-600">
                The Lab
              </.link>
            </nav>
          </div>

          <div class="flex items-center gap-4">
            <div class="badge badge-primary badge-outline text-xs font-mono">
              LiveView
            </div>

            <button
              phx-click="open_cart"
              class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
              aria-label="Open cart"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <span
                :if={cart_count(@cart_items) > 0}
                class="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white"
              >
                {cart_count(@cart_items)}
              </span>
            </button>
          </div>
        </div>
      </header>

      <%!-- LiveView Story Banner --%>
      <div class="bg-indigo-950 text-indigo-200 text-xs py-2 px-4 text-center font-mono">
        Cart state lives on the <strong class="text-white">server</strong> in this LiveView process.
        The timer sends <strong class="text-white">~30 bytes/sec</strong> over WebSocket — only the changed element is patched.
      </div>

      <%!-- Main Content --%>
      <main class="flex-1 container mx-auto px-4 py-8">
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
          <div
            :for={product <- @products}
            class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col"
          >
            <.link navigate={~p"/product/#{product.id}"} class="block h-48 overflow-hidden bg-gray-100 relative group">
              <img
                src={product.image}
                alt={product.name}
                class="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300"
              />
            </.link>
            <div class="p-4 flex flex-col flex-1">
              <.link navigate={~p"/product/#{product.id}"} class="block">
                <h3 class="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">
                  {product.name}
                </h3>
              </.link>
              <p class="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
              <div class="flex justify-between items-center pt-2 border-t border-gray-50">
                <span class="font-bold text-lg text-gray-900">${format_price(product.price)}</span>
                <button
                  phx-click="add_to_cart"
                  phx-value-id={product.id}
                  class="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
                >
                  Add
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <%!-- Cart Drawer Overlay --%>
      <div
        :if={@cart_open}
        phx-click="close_cart"
        class="fixed inset-0 bg-black/40 z-40 transition-opacity"
      />

      <%!-- Cart Drawer --%>
      <div class={[
        "fixed inset-y-0 right-0 w-96 bg-base-100 shadow-2xl z-50 flex flex-col transition-transform duration-300 ease-in-out",
        if(@cart_open, do: "translate-x-0", else: "translate-x-full")
      ]}>
        <div class="p-4 border-b border-base-300 flex justify-between items-center bg-base-200">
          <h2 class="text-xl font-bold">Shopping Cart</h2>
          <button phx-click="close_cart" class="btn btn-ghost btn-sm btn-circle">✕</button>
        </div>

        <%!-- Timer --%>
        <div :if={@seconds_remaining != nil} class="bg-warning/20 text-warning-content px-4 py-2 text-center font-bold text-sm border-b border-warning/30">
          ⏱ Cart expires in: <span class="font-mono">{format_time(@seconds_remaining)}</span>
        </div>

        <%!-- Strategy badge --%>
        <div class="px-4 py-2 bg-primary/10 text-primary text-xs font-mono text-center border-b border-primary/20">
          Strategy: <span class="font-bold">LiveView Server State</span>
          — no localStorage, no Zustand, no Context
        </div>

        <%!-- Items --%>
        <div class="flex-1 overflow-y-auto p-4">
          <p :if={@cart_items == []} class="text-base-content/50 text-center mt-10">
            Your cart is empty.
          </p>
          <div :if={@cart_items != []} class="space-y-4">
            <div
              :for={item <- @cart_items}
              class="flex justify-between items-center border-b border-base-200 pb-3"
            >
              <div>
                <p class="font-medium text-sm">{item.product.name}</p>
                <p class="text-xs text-base-content/50">
                  ${:erlang.float_to_binary(item.product.price, decimals: 2)} × {item.quantity}
                </p>
              </div>
              <div class="flex items-center gap-2">
                <span class="font-bold text-sm">
                  ${:erlang.float_to_binary(item.product.price * item.quantity, decimals: 2)}
                </span>
                <button
                  phx-click="remove_from_cart"
                  phx-value-id={item.product.id}
                  class="btn btn-ghost btn-xs btn-circle text-error"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        </div>

        <%!-- Footer --%>
        <div class="p-4 border-t border-base-300 bg-base-200 space-y-4">
          <%!-- Promo Code --%>
          <div :if={@cart_items != []} class="bg-base-100 p-3 rounded-lg border border-base-300">
            <div :if={@promo_code} class="flex justify-between items-center">
              <span class="text-success font-medium text-sm">✓ Code {String.upcase(@promo_code)} applied!</span>
              <button phx-click="reset_promo" class="text-error text-xs underline">Remove</button>
            </div>
            <div :if={!@promo_code} class="flex gap-2">
              <input
                type="text"
                value={@promo_input}
                phx-keyup="set_promo_input"
                phx-value-value={@promo_input}
                placeholder="Promo code (SAVE10, MINUS20)"
                class="input input-bordered input-sm flex-1 text-xs"
              />
              <button
                phx-click="apply_promo"
                disabled={@promo_status == :validating}
                class="btn btn-neutral btn-sm"
              >
                {if @promo_status == :validating, do: "...", else: "Apply"}
              </button>
            </div>
            <p :if={@promo_status == :invalid} class="text-error text-xs mt-1">Invalid code</p>
          </div>

          <%!-- Totals --%>
          <div>
            <div class="flex justify-between items-center mb-1 text-sm">
              <span class="text-base-content/60">Subtotal:</span>
              <span>${:erlang.float_to_binary(cart_total(@cart_items), decimals: 2)}</span>
            </div>
            <div :if={@discount > 0} class="flex justify-between items-center mb-1 text-sm text-success">
              <span>Discount:</span>
              <span>-${:erlang.float_to_binary(@discount, decimals: 2)}</span>
            </div>
            <div class="flex justify-between items-center mt-2 pt-2 border-t border-base-300">
              <span class="font-bold">Total:</span>
              <span class="font-bold text-xl text-success">
                ${:erlang.float_to_binary(max(cart_total(@cart_items) - @discount, 0.0), decimals: 2)}
              </span>
            </div>
          </div>

          <button class="btn btn-success w-full font-bold">Checkout</button>
          <button :if={@cart_items != []} phx-click="clear_cart" class="btn btn-ghost btn-sm w-full text-error">
            Clear cart
          </button>
        </div>
      </div>
    </div>
    """
  end
end
