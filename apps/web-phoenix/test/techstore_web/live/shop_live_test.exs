defmodule TechstoreWeb.ShopLiveTest do
  use TechstoreWeb.ConnCase

  import Phoenix.LiveViewTest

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
end
