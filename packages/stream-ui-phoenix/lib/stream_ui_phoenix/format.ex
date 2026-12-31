defmodule StreamUiPhoenix.Format do
  @moduledoc "The contract's text formats, printing the same characters as the TypeScript ones."
  import Bitwise

  @doc "A cell: numbers as JavaScript prints them, booleans as Yes or No, null as nothing."
  def cell(nil), do: ""
  def cell(true), do: "Yes"
  def cell(false), do: "No"
  def cell(text) when is_binary(text), do: text
  def cell(number) when is_number(number), do: number(number)

  @doc "`$12.50` for USD and `EUR 12.50` otherwise, always two decimals."
  def price(price, currency) do
    symbol = if currency == "USD", do: "$", else: currency <> " "
    symbol <> fixed2(price)
  end

  @notes %{
    failed: "This screen could not be completed.",
    cancelled: "This screen was cancelled.",
    truncated: "This screen was cut off before it finished."
  }

  @doc "What to tell the reader about a screen that will not finish, or an empty string."
  def status(status), do: Map.get(@notes, status, "")

  # JavaScript's Number::toString: the shortest digits that read back, then its own layout.
  defp number(n) when is_integer(n) and n > -9_007_199_254_740_992 and n < 9_007_199_254_740_992,
    do: Integer.to_string(n)

  defp number(n) when n == 0, do: "0"
  defp number(n) when n < 0, do: "-" <> number(-n)

  defp number(n) do
    [mantissa | exponent] = String.split(Float.to_string(n * 1.0), "e")
    [whole, fraction] = String.split(mantissa, ".")
    exponent = exponent |> List.first("0") |> String.to_integer()

    digits = String.trim_leading(whole <> fraction, "0")
    leading = byte_size(whole <> fraction) - byte_size(digits)
    digits = String.trim_trailing(digits, "0")
    # The value is 0.digits × 10^point.
    layout(digits, byte_size(digits), byte_size(whole) - leading + exponent)
  end

  defp layout(digits, k, point) when k <= point and point <= 21,
    do: digits <> String.duplicate("0", point - k)

  defp layout(digits, _, point) when point > 0 and point <= 21 do
    {whole, fraction} = String.split_at(digits, point)
    whole <> "." <> fraction
  end

  defp layout(digits, _, point) when point > -6 and point <= 0,
    do: "0." <> String.duplicate("0", -point) <> digits

  defp layout(<<first::binary-size(1), rest::binary>>, _, point) do
    mantissa = if rest == "", do: first, else: first <> "." <> rest
    power = point - 1
    mantissa <> "e" <> if(power >= 0, do: "+", else: "") <> Integer.to_string(power)
  end

  # JavaScript's toFixed(2): the nearest hundredth of the exact binary value, halves upwards.
  defp fixed2(n) when abs(n) >= 1.0e21, do: number(n)
  defp fixed2(n) when n < 0, do: "-" <> fixed2(-n)

  defp fixed2(n) do
    <<digits::binary>> = n |> hundredths() |> Integer.to_string() |> String.pad_leading(3, "0")
    {whole, fraction} = String.split_at(digits, -2)
    whole <> "." <> fraction
  end

  defp hundredths(n) do
    <<_::1, exponent::11, fraction::52>> = <<n * 1.0::float>>

    {mantissa, power} =
      if exponent == 0,
        do: {fraction, -1074},
        else: {fraction + (1 <<< 52), exponent - 1075}

    if power >= 0,
      do: (mantissa <<< power) * 100,
      else: (mantissa * 100 + (1 <<< (-power - 1))) >>> -power
  end
end
