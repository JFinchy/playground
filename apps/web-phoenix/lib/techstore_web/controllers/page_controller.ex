defmodule TechstoreWeb.PageController do
  use TechstoreWeb, :controller

  def home(conn, _params) do
    render(conn, :home)
  end
end
