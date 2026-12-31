ExUnit.start()
# Before the sandbox: the table has to outlive the transaction each test rolls back.
Techstore.CatalogFixtures.create_product_table!()
Ecto.Adapters.SQL.Sandbox.mode(Techstore.Repo, :manual)
