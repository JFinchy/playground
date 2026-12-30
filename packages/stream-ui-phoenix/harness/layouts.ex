defmodule StreamUiPhoenix.Harness.Layouts do
  use Phoenix.Component

  def root(assigns) do
    ~H"""
    <!doctype html>
    <html lang="en">
      <head>
        <.head />
        <meta name="csrf-token" content={Plug.CSRFProtection.get_csrf_token()} />
        <script src="/vendor/phoenix/phoenix.min.js">
        </script>
        <script src="/vendor/live_view/phoenix_live_view.min.js">
        </script>
        <script type="module" src="/assets/harness.js">
        </script>
      </head>
      <body>
        {@inner_content}
      </body>
    </html>
    """
  end

  def head(assigns) do
    ~H"""
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>stream-ui-phoenix harness</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/shared/styles.css" />
    <link rel="stylesheet" href="/assets/harness.css" />
    """
  end

  @doc "A page with the harness's styles and no LiveView, for the tests to mount into."
  def blank(assigns) do
    ~H"""
    <!doctype html>
    <html lang="en">
      <head>
        <.head />
      </head>
      <body>
        <header class="lab-bar">
          <h1>Reference</h1>
        </header>
        <main id="stage"></main>
      </body>
    </html>
    """
  end
end
