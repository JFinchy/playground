# The Elixir side of `test/parity.test.ts`: reads cases as JSON on stdin, makes the calls, and
# prints everything the store said and holds.
alias StreamUiPhoenix.TestSupport

# Bytes in and out: the JSON is UTF-8 already.
:io.setopts(:standard_io, encoding: :latin1)
input = :standard_io |> IO.binread(:eof) |> Jason.decode!()

cases =
  Enum.map(input["cases"], fn %{"steps" => steps} ->
    {ui, log, heard} = TestSupport.run(steps)
    TestSupport.plain(%{log: log, heard: heard, snapshot: StreamUiPhoenix.snapshot(ui)})
  end)

numbers =
  Enum.map(input["numbers"], fn text ->
    {:ok, number} = StreamUiPhoenix.JSON.decode(text)

    [
      StreamUiPhoenix.Format.cell(number),
      StreamUiPhoenix.Format.price(number, "USD"),
      StreamUiPhoenix.Format.price(number, "EUR")
    ]
  end)

IO.binwrite(:standard_io, Jason.encode!(%{cases: cases, numbers: numbers}))
