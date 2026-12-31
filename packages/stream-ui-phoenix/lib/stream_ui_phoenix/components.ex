defmodule StreamUiPhoenix.Components do
  @moduledoc """
  Draws a store with the DOM that `@techstore/stream-ui`'s README lays out, so that its
  `styles.css` styles it.

      <StreamUiPhoenix.Components.screen ui={@ui} id="advisor" />

  Buttons send `"sui:press"` with `phx-click`. Sliders and selects send `"sui:change"` through the
  `StreamUiControl` hook of `priv/static/stream_ui_phoenix.js`: `phx-change` needs a form around
  the control, which the shared DOM has none of. Pass both to `StreamUiPhoenix.handle_event/3`.
  """
  use Phoenix.Component
  alias StreamUiPhoenix.Format

  attr :ui, StreamUiPhoenix.Store, required: true

  attr :id, :string,
    required: true,
    doc: "Unique on the page. Every element id starts with it, and events carry it as `screen`."

  attr :target, :any, default: nil, doc: "A `phx-target`, when a LiveComponent holds the store."

  def screen(assigns) do
    # `@ui.root` and `@ui.status` are read in the template itself, never copied into assigns of
    # their own: LiveView then knows the old value, and sends only what differs.
    ~H"""
    <div
      class="sui sui-root"
      id={"#{@id}-n-root"}
      data-status={@ui.status}
      phx-hook="StreamUiScreen"
    >
      <p
        class="sui-status"
        role="status"
        id={"#{@id}-s-root"}
        hidden={Format.status(@ui.status) == ""}
        phx-no-format
      >{Format.status(@ui.status)}</p>
      <.draw
        :for={child <- @ui.root.children}
        :key={child.id}
        node={child}
        screen={@id}
        target={@target}
      />
    </div>
    """
  end

  # Element ids are `screen-kind-node`. The kind is one letter, so that no node id, whatever
  # characters it holds, can spell another node's element.
  defp dom_id(screen, kind, node), do: screen <> "-" <> kind <> "-" <> node

  @text_tags %{"heading" => "h2", "subheading" => "h3", "caption" => "small", "body" => "p"}

  defp draw(%{node: %{type: :text}} = assigns) do
    assigns = assign(assigns, :tags, @text_tags)

    ~H"""
    <.dynamic_tag
      tag_name={@tags[@node.props.variant]}
      id={dom_id(@screen, "n", @node.id)}
      class="sui-text"
      data-variant={@node.props.variant}
      data-tone={@node.props.tone}
      phx-no-format
    >{@node.props.text}</.dynamic_tag>
    """
  end

  defp draw(%{node: %{type: :layout}} = assigns) do
    ~H"""
    <div
      class="sui-layout"
      id={dom_id(@screen, "n", @node.id)}
      data-variant={@node.props.variant}
      data-direction={@node.props.direction}
      data-gap={@node.props.gap}
      role={if @node.props.title != "", do: "group"}
      aria-labelledby={if @node.props.title != "", do: dom_id(@screen, "t", @node.id)}
    >
      <h3
        class="sui-layout__title"
        id={dom_id(@screen, "t", @node.id)}
        hidden={@node.props.title == ""}
        phx-no-format
      >{@node.props.title}</h3>
      <div
        class="sui-layout__body"
        id={dom_id(@screen, "y", @node.id)}
        style={"--sui-columns: #{@node.props.columns}"}
      >
        <.draw
          :for={child <- @node.children}
          :key={child.id}
          node={child}
          screen={@screen}
          target={@target}
        />
      </div>
    </div>
    """
  end

  defp draw(%{node: %{type: :unknown}} = assigns) do
    ~H"""
    <div class="sui-unknown" id={dom_id(@screen, "n", @node.id)}>
      <.draw
        :for={child <- @node.children}
        :key={child.id}
        node={child}
        screen={@screen}
        target={@target}
      />
    </div>
    """
  end

  defp draw(%{node: %{type: :list}} = assigns) do
    ~H"""
    <.dynamic_tag
      tag_name={if @node.props.ordered, do: "ol", else: "ul"}
      id={dom_id(@screen, "n", @node.id)}
      class="sui-list"
    >
      <li :for={item <- @node.props.items} phx-no-format>{item}</li>
    </.dynamic_tag>
    """
  end

  defp draw(%{node: %{type: :table}} = assigns) do
    ~H"""
    <div class="sui-table" id={dom_id(@screen, "n", @node.id)}>
      <table>
        <caption hidden={@node.props.caption == ""} phx-no-format>{@node.props.caption}</caption>
        <thead hidden={@node.props.columns == []}>
          <tr>
            <th :for={column <- @node.props.columns} scope="col" phx-no-format>{column}</th>
          </tr>
        </thead>
        <tbody>
          <tr :for={row <- @node.props.rows}>
            <td :for={cell <- cells(row, @node.props.columns)} phx-no-format>{Format.cell(cell)}</td>
          </tr>
        </tbody>
      </table>
    </div>
    """
  end

  defp draw(%{node: %{type: :metric}} = assigns) do
    ~H"""
    <div class="sui-metric" id={dom_id(@screen, "n", @node.id)} data-trend={@node.props.trend}>
      <p class="sui-metric__label" hidden={@node.props.label == ""} phx-no-format>{@node.props.label}</p>
      <p class="sui-metric__figure" phx-no-format><span class="sui-metric__value">{figure(@node.props.value)}</span> <span class="sui-metric__unit" hidden={@node.props.unit == ""}>{@node.props.unit}</span></p>
      <p class="sui-metric__delta" hidden={@node.props.delta == ""} phx-no-format>{@node.props.delta}</p>
    </div>
    """
  end

  defp draw(%{node: %{type: :button}} = assigns) do
    ~H"""
    <button
      id={dom_id(@screen, "n", @node.id)}
      type="button"
      class="sui-button"
      data-variant={@node.props.variant}
      aria-label={button_name(@node.props)}
      disabled={@node.props.disabled}
      phx-click="sui:press"
      phx-target={@target}
      phx-value-id={@node.id}
      phx-value-screen={@screen}
      phx-no-format
    >{@node.props.label}</button>
    """
  end

  defp draw(%{node: %{type: :slider}} = assigns) do
    ~H"""
    <div class="sui-control sui-slider" id={dom_id(@screen, "n", @node.id)}>
      <label
        class="sui-label"
        hidden={@node.props.label == ""}
        for={dom_id(@screen, "c", @node.id)}
        phx-no-format
      >{@node.props.label}</label>
      <span class="sui-output" aria-hidden="true" phx-no-format>{Format.cell(@node.value)}</span>
      <%!-- The range before the value: a value set against another range would be clamped. --%>
      <input
        class="sui-range"
        type="range"
        id={dom_id(@screen, "c", @node.id)}
        min={Format.cell(@node.props.min)}
        max={Format.cell(@node.props.max)}
        step={Format.cell(@node.props.step)}
        value={Format.cell(@node.value)}
        aria-label={if @node.props.label == "", do: "Value"}
        phx-hook="StreamUiControl"
        data-sui-value={Format.cell(@node.value)}
        data-sui-id={@node.id}
        data-sui-screen={@screen}
        data-sui-target={@target}
      />
    </div>
    """
  end

  defp draw(%{node: %{type: :select}} = assigns) do
    ~H"""
    <div class="sui-control sui-select" id={dom_id(@screen, "n", @node.id)}>
      <label
        class="sui-label"
        hidden={@node.props.label == ""}
        for={dom_id(@screen, "c", @node.id)}
        phx-no-format
      >{@node.props.label}</label>
      <select
        class="sui-input"
        id={dom_id(@screen, "c", @node.id)}
        aria-label={select_name(@node.props)}
        phx-hook="StreamUiControl"
        data-sui-value={@node.value}
        data-sui-id={@node.id}
        data-sui-screen={@screen}
        data-sui-target={@target}
      >
        <option value="" selected={@node.value == ""} phx-no-format>{@node.props.placeholder}</option>
        <option
          :for={option <- @node.props.options}
          value={option.value}
          selected={@node.value == option.value}
          phx-no-format
        >{option.label}</option>
      </select>
    </div>
    """
  end

  defp draw(%{node: %{type: :image}} = assigns) do
    ~H"""
    <div
      class="sui-media sui-image"
      id={dom_id(@screen, "n", @node.id)}
      data-aspect={@node.props.aspect}
    >
      <%!-- The referrer policy has to be there before the first `src`. --%>
      <img referrerpolicy="no-referrer" alt={@node.props.alt} src={present(@node.props.src)} />
    </div>
    """
  end

  defp draw(%{node: %{type: :product}} = assigns) do
    ~H"""
    <article
      class="sui-product"
      id={dom_id(@screen, "n", @node.id)}
      aria-labelledby={if @node.props.name != "", do: dom_id(@screen, "t", @node.id)}
    >
      <%!-- Every part is always there, empty ones hidden: one that appeared later would make
      LiveView move those around it, and a focused button would lose focus. --%>
      <div class="sui-media sui-product__media" hidden={@node.props.image == ""}>
        <img referrerpolicy="no-referrer" alt="" src={present(@node.props.image)} />
      </div>
      <span class="sui-product__badge" hidden={@node.props.badge == ""} phx-no-format>{@node.props.badge}</span>
      <h4
        class="sui-product__name"
        id={dom_id(@screen, "t", @node.id)}
        hidden={@node.props.name == ""}
        phx-no-format
      >{@node.props.name}</h4>
      <span
        class="sui-product__rating"
        role="img"
        hidden={@node.props.rating == nil}
        aria-label={@node.props.rating != nil && "Rated #{Format.cell(@node.props.rating)} out of 5"}
        phx-no-format
      >{stars(@node.props.rating)}</span>
      <p class="sui-product__description" hidden={@node.props.description == ""} phx-no-format>{@node.props.description}</p>
      <div class="sui-product__footer" id={dom_id(@screen, "y", @node.id)}>
        <span class="sui-product__price" hidden={@node.props.price == nil} phx-no-format>{price(@node.props)}</span>
        <button
          id={dom_id(@screen, "b", @node.id)}
          type="button"
          class="sui-button"
          data-variant="primary"
          hidden={@node.props.buttonLabel == ""}
          aria-describedby={if @node.props.name != "", do: dom_id(@screen, "t", @node.id)}
          phx-click="sui:press"
          phx-target={@target}
          phx-value-id={@node.id}
          phx-value-screen={@screen}
          phx-no-format
        >{@node.props.buttonLabel}</button>
      </div>
    </article>
    """
  end

  # As many cells as there are columns, or all of them when there are none.
  defp cells(row, []), do: row

  defp cells(row, columns) do
    width = length(columns)
    taken = Enum.take(row, width)
    taken ++ List.duplicate(nil, width - length(taken))
  end

  defp stars(nil), do: ""
  defp stars(rating), do: "★ " <> Format.cell(rating)

  defp price(%{price: nil}), do: ""
  defp price(%{price: price, currency: currency}), do: Format.price(price, currency)

  defp figure(nil), do: "—"
  defp figure(value), do: Format.cell(value)

  defp present(""), do: nil
  defp present(text), do: text

  defp button_name(%{label: "", action: ""}), do: "Button"
  defp button_name(%{label: "", action: action}), do: action
  defp button_name(_), do: nil

  defp select_name(%{label: "", placeholder: ""}), do: "Choose"
  defp select_name(%{label: "", placeholder: placeholder}), do: placeholder
  defp select_name(_), do: nil
end
