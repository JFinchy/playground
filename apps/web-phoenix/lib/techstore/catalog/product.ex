defmodule Techstore.Catalog.Product do
  use Ecto.Schema

  # Map to Prisma's PascalCase table name and camelCase column names
  @primary_key {:id, :string, autogenerate: false}
  schema "Product" do
    field :name, :string
    field :description, :string
    field :price, :float
    field :image, :string
    field :stock, :integer
  end
end
