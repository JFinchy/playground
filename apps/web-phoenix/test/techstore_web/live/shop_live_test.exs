defmodule TechstoreWeb.ShopLiveTest do
  use TechstoreWeb.ConnCase

  import Phoenix.LiveViewTest

  test "a promo check that outlives the cart is ignored", %{conn: conn} do
    {:ok, view, _html} = live(conn, ~p"/")
    send(view.pid, {:promo_result, {:ok, "SAVE10", 10.0}})
    refute render(view) =~ "applied!"
  end
end
