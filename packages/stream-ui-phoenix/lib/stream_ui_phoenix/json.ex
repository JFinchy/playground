defmodule StreamUiPhoenix.JSON do
  @moduledoc """
  Reads a wire line as `JSON.parse` does.

  Jason would refuse a whole line holding `1e999` or a lone surrogate, where the TypeScript store
  only refuses the value or takes it, so the line is read here instead.

  * Numbers are doubles. One that has no fraction and is exact is returned as an integer (`-0` is
    `0`); one too large is `:infinity` or `:neg_infinity`.
  * An object is `{:object, keys, map}`, its keys in the order JavaScript lists them.
  * A lone surrogate, and a byte that is not UTF-8, is read as U+FFFD: a string here is always
    valid UTF-8.
  """

  @type value ::
          nil
          | boolean()
          | number()
          | :infinity
          | :neg_infinity
          | String.t()
          | [value()]
          | {:object, [String.t()], %{String.t() => value()}}

  @replacement "\uFFFD"
  @max_exact 9_007_199_254_740_992
  # The largest array index: JavaScript lists such keys first, in numeric order.
  @max_index 4_294_967_294

  defguardp is_space(c) when c in [?\s, ?\t, ?\n, ?\r]
  defguardp is_digit(c) when c in ?0..?9

  @spec decode(binary()) :: {:ok, value()} | :error
  def decode(text) do
    {value, rest} = value(skip(text))
    if skip(rest) == "", do: {:ok, value}, else: :error
  catch
    :syntax -> :error
  end

  @doc "A double as this module holds it: an integer when that is the same number."
  def normalize(number)
      when is_integer(number) and number >= -@max_exact and number <= @max_exact,
      do: number

  def normalize(number) when is_integer(number),
    do: to_number(Integer.to_string(number) <> ".0")

  def normalize(float)
      when is_float(float) and float > -@max_exact and float < @max_exact do
    whole = trunc(float)
    if whole == float, do: whole, else: float
  end

  def normalize(float), do: float

  defp skip(<<c, rest::binary>>) when is_space(c), do: skip(rest)
  defp skip(rest), do: rest

  defp value(<<?{, rest::binary>>), do: object(skip(rest), [], %{})
  defp value(<<?[, rest::binary>>), do: array(skip(rest), [])
  defp value(<<?", rest::binary>>), do: string(rest, [])
  defp value(<<"true", rest::binary>>), do: {true, rest}
  defp value(<<"false", rest::binary>>), do: {false, rest}
  defp value(<<"null", rest::binary>>), do: {nil, rest}
  defp value(<<c, _::binary>> = text) when c == ?- or is_digit(c), do: number(text)
  defp value(_), do: throw(:syntax)

  defp array(<<?], rest::binary>>, []), do: {[], rest}

  defp array(text, items) do
    {item, rest} = value(text)

    case skip(rest) do
      <<?,, rest::binary>> -> array(skip(rest), [item | items])
      <<?], rest::binary>> -> {Enum.reverse(items, [item]), rest}
      _ -> throw(:syntax)
    end
  end

  defp object(<<?}, rest::binary>>, [], map), do: {{:object, [], map}, rest}

  defp object(<<?", rest::binary>>, keys, map) do
    {key, rest} = string(rest, [])

    rest =
      case skip(rest) do
        <<?:, rest::binary>> -> skip(rest)
        _ -> throw(:syntax)
      end

    {item, rest} = value(rest)
    # A repeated key keeps its first place and takes the last value.
    keys = if Map.has_key?(map, key), do: keys, else: [key | keys]
    map = Map.put(map, key, item)

    case skip(rest) do
      <<?,, rest::binary>> -> object(skip(rest), keys, map)
      <<?}, rest::binary>> -> {{:object, order(Enum.reverse(keys)), map}, rest}
      _ -> throw(:syntax)
    end
  end

  defp object(_, _, _), do: throw(:syntax)

  defp order(keys) do
    case Enum.split_with(keys, &index?/1) do
      {[], others} -> others
      {indices, others} -> Enum.sort_by(indices, &String.to_integer/1) ++ others
    end
  end

  defp index?("0"), do: true

  defp index?(<<c, rest::binary>> = key) when c in ?1..?9 and byte_size(key) <= 10,
    do: digits?(rest) and String.to_integer(key) <= @max_index

  defp index?(_), do: false

  defp digits?(""), do: true
  defp digits?(<<c, rest::binary>>) when is_digit(c), do: digits?(rest)
  defp digits?(_), do: false

  # Copies runs of plain characters whole.
  defp string(text, parts) do
    length = plain(text, 0)
    <<run::binary-size(^length), rest::binary>> = text
    parts = [parts | run]

    case rest do
      <<?", rest::binary>> ->
        {IO.iodata_to_binary(parts), rest}

      <<?\\, rest::binary>> ->
        {char, rest} = escape(rest)
        string(rest, [parts | char])

      <<c, _::binary>> when c < 0x20 ->
        throw(:syntax)

      <<_, rest::binary>> ->
        string(rest, [parts | @replacement])

      "" ->
        throw(:syntax)
    end
  end

  defp plain(<<c, rest::binary>>, length) when c >= 0x20 and c < 0x80 and c != ?" and c != ?\\,
    do: plain(rest, length + 1)

  defp plain(<<c::utf8, rest::binary>>, length) when c >= 0x80 do
    size =
      cond do
        c < 0x800 -> 2
        c < 0x10000 -> 3
        true -> 4
      end

    plain(rest, length + size)
  end

  defp plain(_, length), do: length

  defp escape(<<c, rest::binary>>) when c in [?", ?\\, ?/], do: {<<c>>, rest}
  defp escape(<<?b, rest::binary>>), do: {"\b", rest}
  defp escape(<<?f, rest::binary>>), do: {"\f", rest}
  defp escape(<<?n, rest::binary>>), do: {"\n", rest}
  defp escape(<<?r, rest::binary>>), do: {"\r", rest}
  defp escape(<<?t, rest::binary>>), do: {"\t", rest}

  defp escape(<<?u, rest::binary>>) do
    case hex(rest) do
      {high, rest} when high in 0xD800..0xDBFF -> pair(high, rest)
      {low, rest} when low in 0xDC00..0xDFFF -> {@replacement, rest}
      {code, rest} -> {<<code::utf8>>, rest}
    end
  end

  defp escape(_), do: throw(:syntax)

  defp pair(high, <<?\\, ?u, rest::binary>> = text) do
    case hex(rest) do
      {low, rest} when low in 0xDC00..0xDFFF ->
        {<<0x10000 + (high - 0xD800) * 0x400 + (low - 0xDC00)::utf8>>, rest}

      _ ->
        {@replacement, text}
    end
  end

  defp pair(_, text), do: {@replacement, text}

  defp hex(<<digits::binary-size(4), rest::binary>>) do
    case Base.decode16(digits, case: :mixed) do
      {:ok, <<code::16>>} -> {code, rest}
      :error -> throw(:syntax)
    end
  end

  defp hex(_), do: throw(:syntax)

  defp number(text) do
    after_sign =
      case text do
        <<?-, rest::binary>> -> rest
        _ -> text
      end

    after_integer =
      case after_sign do
        <<?0, rest::binary>> -> rest
        <<c, rest::binary>> when c in ?1..?9 -> skip_digits(rest)
        _ -> throw(:syntax)
      end

    after_fraction =
      case after_integer do
        <<?., c, rest::binary>> when is_digit(c) -> skip_digits(rest)
        <<?., _::binary>> -> throw(:syntax)
        _ -> after_integer
      end

    rest =
      case after_fraction do
        <<e, sign, c, rest::binary>> when e in [?e, ?E] and sign in [?+, ?-] and is_digit(c) ->
          skip_digits(rest)

        <<e, c, rest::binary>> when e in [?e, ?E] and is_digit(c) ->
          skip_digits(rest)

        <<e, _::binary>> when e in [?e, ?E] ->
          throw(:syntax)

        _ ->
          after_fraction
      end

    {to_number(binary_part(text, 0, byte_size(text) - byte_size(rest))), rest}
  end

  defp skip_digits(<<c, rest::binary>>) when is_digit(c), do: skip_digits(rest)
  defp skip_digits(rest), do: rest

  # `source` is a number in the JSON grammar. Erlang wants a fraction, and raises out of range.
  defp to_number(source) do
    [mantissa | exponent] = :binary.split(source, ["e", "E"])

    mantissa =
      if :binary.match(mantissa, ".") == :nomatch, do: mantissa <> ".0", else: mantissa

    float_text =
      case exponent do
        [] -> mantissa
        [digits] -> mantissa <> "e" <> digits
      end

    try do
      normalize(:erlang.binary_to_float(float_text))
    rescue
      ArgumentError -> out_of_range(mantissa)
    end
  end

  # Erlang rounds a number too small to zero itself, so only overflow (or a zero written with
  # a huge exponent) arrives here.
  defp out_of_range(mantissa) do
    cond do
      Regex.match?(~r/\A-?[0.]*\z/, mantissa) -> 0
      String.starts_with?(mantissa, "-") -> :neg_infinity
      true -> :infinity
    end
  end
end
