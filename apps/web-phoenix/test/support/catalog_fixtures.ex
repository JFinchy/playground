defmodule Techstore.CatalogFixtures do
  @moduledoc """
  The catalogue the tests run against. Prisma owns the real table
  (packages/db/prisma/schema.prisma), so no Ecto migration creates it; the test database
  gets its own copy of the DDL Prisma writes, and `schema_test.exs` holds the two together.
  """

  alias Techstore.Repo

  @doc "Makes an empty Product table, replacing whatever an earlier run left."
  def create_product_table! do
    Repo.query!(~s|DROP TABLE IF EXISTS "Product"|)

    Repo.query!("""
    CREATE TABLE "Product" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "name" TEXT NOT NULL,
      "description" TEXT NOT NULL,
      "price" REAL NOT NULL,
      "image" TEXT NOT NULL,
      "stock" INTEGER NOT NULL DEFAULT 0,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL
    )
    """)
  end

  def product_fixture(attrs \\ %{}) do
    product =
      Map.merge(
        %{
          id: Ecto.UUID.generate(),
          name: "Test Gadget",
          description: "A fixture",
          price: 9.5,
          image: "https://example.com/gadget.png",
          stock: 10
        },
        Map.new(attrs)
      )

    Repo.query!(
      ~s|INSERT INTO "Product" (id, name, description, price, image, stock, "updatedAt") | <>
        "VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)",
      [product.id, product.name, product.description, product.price, product.image, product.stock]
    )

    product
  end
end
