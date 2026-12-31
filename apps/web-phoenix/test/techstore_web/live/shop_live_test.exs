defmodule TechstoreWeb.ShopLiveTest do
  use TechstoreWeb.ConnCase

  import Phoenix.LiveViewTest
  import Techstore.CatalogFixtures

  test "a promo check that outlives the cart is ignored", %{conn: conn} do
    {:ok, view, _html} = live(conn, ~p"/")
    send(view.pid, {:promo_result, {:ok, "SAVE10", 10.0}})
    refute render(view) =~ "applied!"
  end

  # Focus is the browser's part (assets/js/app.js); `pnpm a11y` walks it.
  test "the cart is a dialog, inert until it is opened", %{conn: conn} do
    {:ok, view, _html} = live(conn, ~p"/")
    dialog = ~s(#cart-drawer[role="dialog"][aria-modal="true"][aria-labelledby="cart-title"])

    assert has_element?(view, dialog <> "[inert]")
    assert has_element?(view, "h2#cart-title", "Shopping Cart")
    refute has_element?(view, "header[inert], main[inert]")

    view |> element("#open-cart") |> render_click()

    refute has_element?(view, "#cart-drawer[inert]")
    assert has_element?(view, "header[inert]")
    assert has_element?(view, "main[inert]")
    assert has_element?(view, "[inert] > #internals")
  end

  test "Escape closes the cart", %{conn: conn} do
    {:ok, view, _html} = live(conn, ~p"/")
    view |> element("#open-cart") |> render_click()

    view |> element("#cart-drawer") |> render_keydown(%{"key" => "Escape"})

    assert has_element?(view, "#cart-drawer[inert]")
    refute has_element?(view, "header[inert], main[inert]")
  end

  test "the product grid has a heading", %{conn: conn} do
    {:ok, view, _html} = live(conn, ~p"/")
    assert has_element?(view, "main h2.sr-only", "Products")
  end

  # The cart lives in this process. A query that gives up on a busy database raises, the
  # LiveView restarts and the cart is gone, so moving between pages must not query.
  test "opening a product uses the catalogue already loaded", %{conn: conn} do
    product = product_fixture(name: "Held Gadget")
    {:ok, view, _html} = live(conn, ~p"/")
    Techstore.Repo.query!(~s|DELETE FROM "Product"|)

    html = render_patch(view, ~p"/product/#{product.id}")

    assert html =~ "Held Gadget"
    refute html =~ "Product not found"
  end

  test "an unknown product is not found", %{conn: conn} do
    {:ok, view, _html} = live(conn, ~p"/")

    assert render_patch(view, ~p"/product/#{Ecto.UUID.generate()}") =~ "Product not found"
  end
end
