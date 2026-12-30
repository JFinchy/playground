defmodule StreamUiPhoenix.Node do
  @moduledoc """
  One node of a screen, with every prop present. `value` is set on sliders and selects only, and
  is the one to draw. A node that did not change, and has no changed descendant, is the very same
  term as before.
  """
  @enforce_keys [:id, :type, :props, :children]
  defstruct [:id, :type, :props, :children, :value]

  @type t :: %__MODULE__{
          id: String.t(),
          type: atom(),
          props: map(),
          children: [t()],
          value: number() | String.t() | nil
        }
end
