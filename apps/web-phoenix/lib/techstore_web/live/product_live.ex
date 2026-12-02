defmodule TechstoreWeb.ProductLive do
  use TechstoreWeb, :live_view

  alias Techstore.Catalog

  def mount(%{"id" => id}, _session, socket) do
    case Catalog.get_product(id) do
      nil ->
        {:ok, socket |> put_flash(:error, "Product not found") |> redirect(to: ~p"/")}

      product ->
        {:ok,
         socket
         |> assign(:product, product)
         |> assign(:added, false)}
    end
  end

  def handle_event("add_to_cart", _params, socket) do
    # In a real app this would push to the parent LiveView or a shared cart store.
    # Here we show the feedback locally and link back to the shop.
    {:noreply,
     socket
     |> assign(:added, true)
     |> push_navigate(to: ~p"/?add=#{socket.assigns.product.id}")}
  end

  def render(assigns) do
    ~H"""
    <div class="min-h-screen bg-base-200">
      <header class="bg-base-100 border-b border-base-300 sticky top-0 z-40 shadow-sm">
        <div class="container mx-auto px-4 h-16 flex items-center gap-4">
          <.link navigate={~p"/"} class="btn btn-ghost btn-sm gap-2">
            ← Back to Shop
          </.link>
          <h1 class="text-lg font-black">
            <span class="text-primary">TechStore</span>
            <span class="font-light text-base-content/40"> Phoenix</span>
          </h1>
        </div>
      </header>

      <main class="container mx-auto px-4 py-8">
        <div class="bg-base-100 rounded-xl shadow-sm border border-base-300 overflow-hidden">
          <div class="p-6">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div class="bg-base-200 rounded-lg aspect-square overflow-hidden">
                <img
                  src={@product.image}
                  alt={@product.name}
                  class="w-full h-full object-cover"
                />
              </div>

              <div class="flex flex-col">
                <h1 class="text-3xl font-black text-base-content mb-2">{@product.name}</h1>
                <p class="text-2xl font-bold text-primary mb-6">
                  ${:erlang.float_to_binary(@product.price, decimals: 2)}
                </p>

                <div class="text-base-content/70 mb-8 space-y-2 text-sm">
                  <p>{@product.description}</p>
                  <p class="font-medium">Stock: {@product.stock} units</p>
                </div>

                <div class="mt-auto">
                  <div class="bg-primary/5 p-4 rounded-lg border border-primary/20 mb-4">
                    <p class="text-sm font-medium text-primary mb-1">Phoenix LiveView</p>
                    <p class="text-xs text-base-content/50">
                      Adding to cart navigates back and updates server-side cart state — no client JS state needed.
                    </p>
                  </div>

                  <button
                    phx-click="add_to_cart"
                    class="btn btn-primary btn-lg w-full"
                  >
                    Add to Cart
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
    """
  end
end
