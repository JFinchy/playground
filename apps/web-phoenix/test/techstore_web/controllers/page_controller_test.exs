defmodule TechstoreWeb.PageControllerTest do
  use TechstoreWeb.ConnCase

  import Techstore.CatalogFixtures

  # "/" is ShopLive; this is its first, server-rendered response.
  test "GET / serves the storefront with the catalogue", %{conn: conn} do
    product_fixture(name: "Served Gadget", price: 107.0)

    html = conn |> get(~p"/") |> html_response(200)

    assert html =~ "TechStore"
    assert html =~ "Served Gadget"
    assert html =~ "$107<"
  end
end
