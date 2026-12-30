defmodule TechstoreWeb.ShopLive do
  use TechstoreWeb, :live_view

  alias Techstore.Catalog

  @initial_timer 300
  @valid_promos %{
    "SAVE10" => {:percent, 10},
    "MINUS20" => {:flat, 20}
  }

  def mount(params, _session, socket) do
    {:ok, mount_base(socket, params)}
  end

  defp mount_base(socket, params) do
    products = Catalog.list_products()

    socket
    |> assign(:catalogue, products)
    |> assign(:products, scale_products(products, params))
    |> assign(:product, nil)
    |> assign(:cart_items, [])
    |> assign(:cart_open, false)
    |> assign(:promo_code, nil)
    |> assign(:promo_input, "")
    |> assign(:promo_status, :idle)
    |> assign(:discount, 0.0)
    |> assign(:seconds_remaining, nil)
    |> assign(:render_count, 0)
  end

  # No query: a busy database raises, and the restart would lose the cart. A direct visit
  # has just read the catalogue in mount.
  def handle_params(%{"id" => id}, _uri, socket) do
    {:noreply, assign(socket, :product, Enum.find(socket.assigns.catalogue, &(&1.id == id)))}
  end

  def handle_params(params, _uri, socket) do
    {:noreply,
     socket
     |> assign(:product, nil)
     |> assign(:products, scale_products(socket.assigns.catalogue, params))}
  end

  def handle_event("add_to_cart", %{"id" => id}, socket) do
    # Detail pages and repeated cards must resolve against the full catalogue,
    # not a scaled display list that may be empty or omit the requested ID.
    case Enum.find(socket.assigns.catalogue, &(&1.id == id)) do
      nil ->
        {:noreply, socket}

      product ->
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
         |> assign(:seconds_remaining, seconds)}
    end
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

  def handle_event("set_promo_input", %{"code" => value}, socket) do
    {:noreply, assign(socket, :promo_input, value)}
  end

  def handle_event("apply_promo", _params, socket) do
    code = socket.assigns.promo_input |> String.trim() |> String.upcase()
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

  # The reservation may expire while a code is being checked, which resets the
  # promo: an answer that arrives then is for a cart that no longer exists.
  def handle_info({:promo_result, _result}, %{assigns: %{promo_status: status}} = socket)
      when status != :validating do
    {:noreply, socket}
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

  defp scale_products([], _params), do: []

  defp scale_products(products, %{"count" => raw}) when is_binary(raw) do
    # ASCII digits with an optional fraction, matching the JS and Rust parsers.
    # Parse only the integer part: fractions floor and huge integers safely cap.
    with true <- Regex.match?(~r/\A\d+(?:\.\d+)?\z/, raw),
         [whole | _] <- String.split(raw, "."),
         {count, ""} <- Integer.parse(whole) do
      products |> Stream.cycle() |> Enum.take(min(count, 5_000))
    else
      _ -> products
    end
  end

  defp scale_products(products, _params), do: products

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

  # Same markup as web-react's ProductDetail (checked by `pnpm parity`).
  attr :product, :any, required: true

  defp product_detail(%{product: nil} = assigns) do
    ~H"""
    <div class="p-8 text-center text-red-600">Product not found</div>
    """
  end

  defp product_detail(assigns) do
    ~H"""
    <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      <div class="p-6">
        <.link patch={~p"/"} class="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">
          ← Back to Products
        </.link>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div class="bg-gray-100 rounded-lg aspect-square overflow-hidden">
            <img src={@product.image} alt={@product.name} class="w-full h-full object-cover" />
          </div>

          <div class="flex flex-col">
            <h1 class="text-3xl font-black text-gray-900 mb-2">{@product.name}</h1>
            <p class="text-2xl font-bold text-blue-600 mb-6">${format_price(@product.price)}</p>

            <div class="prose prose-sm text-gray-600 mb-8">
              <p>{@product.description}</p>
              <p>Stock: {@product.stock}</p>
            </div>

            <div class="mt-auto">
              <div class="bg-gray-50 p-4 rounded-lg border border-gray-100 mb-4">
                <p class="text-sm font-medium text-gray-500 mb-2">
                  Active Strategy: <span class="text-gray-900 font-bold uppercase">LiveView server state</span>
                </p>
                <p class="text-xs text-gray-500">Adding to cart updates this LiveView process.</p>
              </div>

              <button
                phx-click="add_to_cart"
                phx-value-id={@product.id}
                class="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg"
              >
                Add to Cart
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    """
  end

  def render(assigns) do
    ~H"""
    <div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      <%!-- Header --%>
      <header
        id="header"
        class="bg-white border-b sticky top-0 z-10 transition-colors duration-300"
        inert={@cart_open}
      >
        <div class="container mx-auto px-4 h-16 flex justify-between items-center">
          <div class="flex items-center gap-8">
            <h1 class="text-xl font-black tracking-tight text-blue-600">
              TechStore <span class="font-light text-gray-500">Phoenix</span>
            </h1>
            <nav class="hidden md:flex gap-4">
              <.link patch={~p"/"} class="text-sm font-medium text-gray-600 hover:text-blue-600">
                Shop
              </.link>
              <.link navigate={~p"/lab"} class="text-sm font-medium text-gray-600 hover:text-blue-600">
                The Lab
              </.link>
            </nav>
          </div>

          <div class="flex items-center gap-4">
            <button
              type="button"
              phx-click={
                JS.toggle(to: "#internals")
                |> JS.toggle_attribute({"aria-expanded", "true", "false"})
              }
              aria-expanded="false"
              aria-controls="internals"
              class="text-xs font-medium text-gray-500 hover:text-blue-600 border border-gray-200 rounded px-2 py-1"
            >
              Under the hood
            </button>

            <button
              phx-click="open_cart"
              class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
              id="open-cart"
              aria-label="Open cart"
              aria-labelledby="open-cart cart-count"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <span
                :if={cart_count(@cart_items) > 0}
                id="cart-count"
                class="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white"
              >
                {cart_count(@cart_items)}
              </span>
            </button>
          </div>
        </div>
      </header>

      <%!-- Demo internals sit behind the header toggle (toggled client-side, no
           round trip), so the storefront lines up with the other five apps. --%>
      <%!-- The wrapper takes `inert`: LiveView would not patch it onto an ignored element. --%>
      <div inert={@cart_open}>
        <section id="internals" aria-label="Under the hood" class="hidden bg-white border-b" phx-update="ignore">
          <div class="container mx-auto px-4 py-4 text-sm text-gray-700 font-mono">
            Cart state lives on the <strong>server</strong> in this LiveView process.
            The timer sends <strong>~30 bytes/sec</strong> over WebSocket; only the changed element is patched.
          </div>
        </section>
      </div>

      <%!-- Main Content --%>
      <main class="flex-1 container mx-auto px-4 py-8" inert={@cart_open}>
        <.product_detail :if={@live_action == :show} product={@product} />
        <h2 :if={@live_action == :index} class="sr-only">Products</h2>
        <div :if={@live_action == :index} class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
          <div
            :for={product <- @products}
            class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col"
          >
            <.link patch={~p"/product/#{product.id}"} class="block h-48 overflow-hidden bg-gray-100 relative group">
              <img
                src={product.image}
                alt={product.name}
                class="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300"
              />
            </.link>
            <div class="p-4 flex flex-col flex-1">
              <.link patch={~p"/product/#{product.id}"} class="block">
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

      <%!-- Cart drawer: same markup as web-react (checked by `pnpm parity`). The CartDrawer
           hook (assets/js/app.js) moves focus in and back out. --%>
      <div
        id="cart-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        inert={!@cart_open}
        phx-hook="CartDrawer"
        phx-window-keydown={@cart_open && "close_cart"}
        phx-key="escape"
        class={[
          "fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col",
          if(@cart_open, do: "translate-x-0", else: "translate-x-full")
        ]}
      >
        <div class="p-4 border-b flex justify-between items-center bg-gray-50">
          <h2 id="cart-title" class="text-xl font-bold">Shopping Cart</h2>
          <button phx-click="close_cart" class="text-gray-500 hover:text-black">Close</button>
        </div>

        <%!-- Rows that come and go are always rendered and hidden with a class:
             an `:if` here makes LiveView's patcher insert a node mid-drawer and
             re-match every id-less sibling after it (33 mutations per first Add). --%>
        <div
          id="cart-timer"
          class={["bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm", @seconds_remaining == nil && "hidden"]}
        >
          Time Remaining: {format_time(@seconds_remaining || 0)}
        </div>

        <div class="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
          Active Strategy: <span class="font-bold uppercase">LiveView server state</span>
        </div>

        <div class="flex-1 overflow-y-auto p-4">
          <p class={["text-gray-500 text-center mt-10", @cart_items != [] && "hidden"]}>Your cart is empty.</p>
          <div id="cart-items" class={["space-y-4", @cart_items == [] && "hidden"]}>
            <div
              :for={item <- @cart_items}
              id={"cart-item-#{item.product.id}"}
              class="flex justify-between items-center border-b pb-2"
            >
              <div>
                <p class="font-medium">{item.product.name}</p>
                <p class="text-sm text-gray-500">${format_price(item.product.price)} x {item.quantity}</p>
              </div>
              <div class="flex items-center gap-3">
                <span class="font-bold">
                  ${:erlang.float_to_binary(item.product.price * item.quantity, decimals: 2)}
                </span>
                <button
                  phx-click="remove_from_cart"
                  phx-value-id={item.product.id}
                  class="text-gray-500 hover:text-red-600"
                  aria-label={"Remove #{item.product.name}"}
                >
                  ×
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="p-4 border-t bg-gray-50 space-y-4">
          <div aria-live="polite" class={["bg-white p-3 rounded border border-gray-200", @cart_items == [] && "hidden"]}>
            <div :if={@promo_code} class="flex justify-between items-center">
              <span class="text-green-700 font-medium">Code {String.upcase(@promo_code)} applied!</span>
              <button phx-click="reset_promo" class="text-red-600 text-xs underline">Remove</button>
            </div>
            <form :if={!@promo_code} phx-change="set_promo_input" phx-submit="apply_promo" class="flex gap-2">
              <input
                type="text"
                name="code"
                value={@promo_input}
                placeholder="Promo Code"
                class="flex-1 border rounded px-2 py-1 text-sm"
              />
              <button
                type="submit"
                disabled={@promo_status == :validating}
                class="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
              >
                {if @promo_status == :validating, do: "...", else: "Apply"}
              </button>
            </form>
            <p :if={@promo_status == :invalid} class="text-red-600 text-xs mt-1">Invalid code</p>
          </div>

          <div>
            <div class="flex justify-between items-center mb-1">
              <span class="text-gray-600">Subtotal:</span>
              <span class="font-medium">${:erlang.float_to_binary(cart_total(@cart_items), decimals: 2)}</span>
            </div>
            <div :if={@discount > 0} class="flex justify-between items-center mb-1 text-green-700">
              <span>Discount:</span>
              <span>-${:erlang.float_to_binary(@discount, decimals: 2)}</span>
            </div>
            <div class="flex justify-between items-center mt-2 pt-2 border-t">
              <span class="font-bold text-lg">Total:</span>
              <span class="font-bold text-xl text-green-700">
                ${:erlang.float_to_binary(max(cart_total(@cart_items) - @discount, 0.0), decimals: 2)}
              </span>
            </div>
          </div>

          <button class="w-full bg-green-700 text-white py-3 rounded-lg font-bold hover:bg-green-800">Checkout</button>
        </div>
      </div>

      <div
        :if={@cart_open}
        id="cart-backdrop"
        phx-click="close_cart"
        class="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300"
      />
    </div>
    """
  end
end
