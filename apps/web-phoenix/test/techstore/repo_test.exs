defmodule Techstore.RepoTest do
  use ExUnit.Case

  alias Techstore.Repo

  # Prisma owns the database, and the other apps write to it too. A journal mode is stored in
  # the file, so choosing one here chooses it for all of them.
  # A second repo on a database of its own, outside the sandbox.
  defp connect(database) do
    pid =
      start_supervised!(
        {Repo, name: nil, database: database, pool: DBConnection.ConnectionPool, pool_size: 1}
      )

    default = Repo.put_dynamic_repo(pid)
    on_exit(fn -> Repo.put_dynamic_repo(default) end)
  end

  defp create(database) do
    {:ok, db} = Exqlite.Sqlite3.open(database)
    :ok = Exqlite.Sqlite3.execute(db, "PRAGMA journal_mode = delete; CREATE TABLE t (x)")
    db
  end

  @tag :tmp_dir
  test "connecting leaves the database's journal mode alone", %{tmp_dir: dir} do
    database = Path.join(dir, "prisma.db")
    :ok = database |> create() |> Exqlite.Sqlite3.close()
    connect(database)

    assert Repo.query!("PRAGMA journal_mode").rows == [["delete"]]
  end

  # Prisma waits 5 s for another app's write; ecto_sqlite3's default gives up after 2.
  @tag :tmp_dir
  test "a read waits out a writer that commits for 3 s", %{tmp_dir: dir} do
    database = Path.join(dir, "busy.db")
    writer = create(database)
    connect(database)
    Repo.query!("SELECT x FROM t")
    :ok = Exqlite.Sqlite3.execute(writer, "BEGIN EXCLUSIVE")

    release =
      Task.async(fn ->
        Process.sleep(3_000)
        :ok = Exqlite.Sqlite3.execute(writer, "COMMIT")
      end)

    assert Repo.query!("SELECT x FROM t").rows == []
    Task.await(release)
    :ok = Exqlite.Sqlite3.close(writer)
  end
end
