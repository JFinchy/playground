defmodule TechstoreWeb.LabLive do
  use TechstoreWeb, :live_view

  alias Techstore.Catalog

  @doc """
  The Lab: demonstrates LiveView's unique capabilities vs. React.

  1. Streams — inserting/removing items from a large list without sending the full list
     over the wire (equivalent to React's useDeferredValue for big list performance).

  2. Tick counter — shows that a timer ticking every second only patches the timer
     element, NOT the product list (equivalent to the Zustand selector demo in React).
  """

  def mount(_params, _session, socket) do
    products = Catalog.list_products()
    socket =
      socket
      |> stream(:products, products)
      |> assign(:query, "")
      |> assign(:tick, 0)
      |> assign(:all_products, products)
      |> assign(:demo_note, nil)

    if connected?(socket) do
      :timer.send_interval(1000, self(), :tick)
    end

    {:ok, socket}
  end

  def handle_event("search", %{"q" => q}, socket) do
    lower = String.downcase(q)
    filtered = Enum.filter(socket.assigns.all_products, &String.contains?(String.downcase(&1.name), lower))
    {:noreply,
     socket
     |> stream(:products, filtered, reset: true)
     |> assign(:query, q)}
  end

  def handle_info(:tick, socket) do
    {:noreply, assign(socket, :tick, socket.assigns.tick + 1)}
  end

  def render(assigns) do
    ~H"""
    <div class="min-h-screen bg-base-200">
      <header class="bg-base-100 border-b border-base-300 sticky top-0 z-40 shadow-sm">
        <div class="container mx-auto px-4 h-16 flex items-center justify-between">
          <div class="flex items-center gap-4">
            <.link navigate={~p"/"} class="btn btn-ghost btn-sm">← Shop</.link>
            <h1 class="text-lg font-black">
              <span class="text-primary">TechStore</span>
              <span class="font-light text-base-content/40"> / The Lab</span>
            </h1>
          </div>
          <div class="font-mono text-sm bg-warning/10 text-warning-content px-3 py-1 rounded-full border border-warning/30">
            ⏱ Tick: <span class="font-bold">{@tick}</span>
            <span class="text-xs text-base-content/40 ml-1">(only this number is patched)</span>
          </div>
        </div>
      </header>

      <main class="container mx-auto px-4 py-8 space-y-8">
        <%!-- Demo 1: Streams --%>
        <div class="bg-base-100 rounded-xl border border-base-300 p-6">
          <h2 class="text-xl font-bold mb-1">LiveView Streams</h2>
          <p class="text-sm text-base-content/60 mb-4">
            Equivalent to React's <code class="bg-base-200 px-1 rounded">useDeferredValue</code> for large lists.
            Filtering resets the stream — only changed DOM nodes are updated, not the full list.
          </p>

          <div class="mb-4">
            <input
              type="text"
              phx-keyup="search"
              phx-value-q=""
              name="q"
              value={@query}
              placeholder="Filter products by name..."
              class="input input-bordered w-full max-w-md"
            />
          </div>

          <div id="product-stream" phx-update="stream" class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-4">
            <div
              :for={{dom_id, product} <- @streams.products}
              id={dom_id}
              class="bg-base-200 rounded-lg p-3 flex items-center gap-3"
            >
              <img src={product.image} alt={product.name} class="w-10 h-10 object-cover rounded" />
              <div class="min-w-0">
                <p class="font-medium text-sm truncate">{product.name}</p>
                <p class="text-xs text-base-content/50">${:erlang.float_to_binary(product.price, decimals: 2)}</p>
              </div>
            </div>
          </div>
        </div>

        <%!-- Demo 2: Diff explanation --%>
        <div class="bg-base-100 rounded-xl border border-base-300 p-6">
          <h2 class="text-xl font-bold mb-1">The Timer Story</h2>
          <p class="text-sm text-base-content/60 mb-4">
            Equivalent to React's <strong>re-render problem</strong> with Context.
          </p>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="bg-error/10 border border-error/30 rounded-lg p-4">
              <h3 class="font-bold text-error mb-2">React + Context (bad)</h3>
              <p class="text-sm text-base-content/70">
                Timer state lives in <code class="bg-base-200 px-1 rounded">CartContext</code>.
                Every tick re-renders <em>every</em> consumer — Header, ProductList, CartDrawer —
                even if their cart items didn't change. The Header "flash" shows this.
              </p>
            </div>
            <div class="bg-success/10 border border-success/30 rounded-lg p-4">
              <h3 class="font-bold text-success mb-2">LiveView (good)</h3>
              <p class="text-sm text-base-content/70">
                <code class="bg-base-200 px-1 rounded">handle_info(:tick)</code> runs every second.
                LiveView diffs the new HTML against the old — only the
                <code class="bg-base-200 px-1 rounded">@tick</code> text node changes.
                The product grid DOM is untouched. ~30 bytes/sec over WebSocket.
              </p>
            </div>
          </div>

          <div class="mt-4 bg-indigo-950 text-indigo-200 rounded-lg p-4 font-mono text-xs overflow-auto">
            <p class="text-indigo-400 mb-1"># Server sends this diff every second:</p>
            <p>{"{\"0\": [\"3\", [{\"d\": [[\"" <> Integer.to_string(@tick) <> "\"]], \"r\": 1}]]}"}</p>
            <p class="text-indigo-400 mt-2 text-[10px]">~{byte_size("{\"0\": [\"3\", [{\"d\": [[\"#{@tick}\"]], \"r\": 1}]]}") } bytes — not a full page re-render</p>
          </div>
        </div>
      </main>
    </div>
    """
  end
end
