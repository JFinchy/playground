defmodule StreamUiPhoenix.Text do
  @moduledoc false
  # Caps count Unicode code points, as the contract says.

  @doc "True when `text` has more than `max` code points."
  def exceeds?(text, max) when byte_size(text) <= max, do: false
  def exceeds?(text, max) when byte_size(text) > max * 4, do: true
  def exceeds?(text, max), do: count(text, 0) > max

  # Every byte but a continuation byte starts a code point.
  defp count(<<0b10::2, _::6, rest::binary>>, n), do: count(rest, n)
  defp count(<<_, rest::binary>>, n), do: count(rest, n + 1)
  defp count("", n), do: n

  @doc "The first `max` code points of valid UTF-8."
  def take(text, max), do: binary_part(text, 0, length_of(text, max, 0))

  defp length_of(<<_::utf8, rest::binary>> = text, left, bytes) when left > 0,
    do: length_of(rest, left - 1, bytes + byte_size(text) - byte_size(rest))

  defp length_of(_, _, bytes), do: bytes

  @doc """
  The first 64 UTF-16 code units, as JavaScript's `slice` cuts them. Half a character, which a
  string here cannot hold, is read as U+FFFD.
  """
  def shorten(text), do: utf16(text, 64, [])

  defp utf16(_, 0, taken), do: IO.iodata_to_binary(taken)

  defp utf16(<<c::utf8, rest::binary>>, left, taken) when c < 0x10000,
    do: utf16(rest, left - 1, [taken | <<c::utf8>>])

  defp utf16(<<c::utf8, rest::binary>>, left, taken) when left >= 2,
    do: utf16(rest, left - 2, [taken | <<c::utf8>>])

  defp utf16(<<_::utf8, _::binary>>, _, taken), do: IO.iodata_to_binary([taken | "\uFFFD"])
  defp utf16("", _, taken), do: IO.iodata_to_binary(taken)
end
