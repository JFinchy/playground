defmodule Techstore.Catalog do
  import Ecto.Query
  alias Techstore.Repo
  alias Techstore.Catalog.Product

  def list_products do
    Repo.all(from p in Product, order_by: [asc: p.name])
  end

  def get_product!(id) do
    Repo.get!(Product, id)
  end

  def get_product(id) do
    Repo.get(Product, id)
  end
end
