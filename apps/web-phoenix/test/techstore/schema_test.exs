defmodule Techstore.SchemaTest do
  use Techstore.DataCase

  @prisma Path.expand("../../../../packages/db/prisma/schema.prisma", __DIR__)
  @external_resource @prisma

  # The test table is a copy; this fails when Prisma's model and the copy drift apart.
  test "the test database's Product table has the columns of Prisma's model" do
    [_, model] = Regex.run(~r/^model Product \{(.*?)^\}/ms, File.read!(@prisma))

    # Scalar fields only: relations are lists or other models, and have no column.
    fields =
      Regex.scan(~r/^\s+(\w+)\s+(?:String|Int|Float|DateTime|Boolean)\??(?:\s|$)/m, model)
      |> Enum.map(&Enum.at(&1, 1))

    %{rows: rows} = Repo.query!(~s|SELECT name FROM pragma_table_info('Product')|)

    assert "createdAt" in fields
    assert Enum.sort(List.flatten(rows)) == Enum.sort(fields)
  end
end
