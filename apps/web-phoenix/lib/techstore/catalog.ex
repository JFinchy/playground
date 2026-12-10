defmodule Techstore.Catalog do
  import Ecto.Query
  alias Techstore.Repo
  alias Techstore.Catalog.Product

  # Insertion order, the order api-rest (Prisma findMany) returns and every other
  # frontend shows. Sorting by name put "Tech Gadget 10" right after "1".
  def list_products do
    Repo.all(from p in Product, order_by: fragment("rowid"))
  end

  def get_product!(id) do
    Repo.get!(Product, id)
  end

  def get_product(id) do
    Repo.get(Product, id)
  end
end
