defmodule StreamUiPhoenix.Harness.BlankController do
  use Phoenix.Controller, formats: [:html]

  def show(conn, _) do
    conn
    |> put_root_layout(false)
    |> put_view(StreamUiPhoenix.Harness.Layouts)
    |> render(:blank)
  end
end
