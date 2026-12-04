// M5 negative Icarus testbench: the transition takes LONGER than the spec
// bound (`within 50`, action completes at +77ns of simulated time). The
// facts JSONL carries the honest measurement; the door must fail it.
// Companion spec: specs/browser/m5-events-negative.t27
`timescale 1ns/1ps
module tb;
    localparam integer LOAD_DELAY = 77;  // ns -- exceeds the spec's 50 bound

    integer elapsed;

    task emit_fact(input [8*16-1:0] event_name, input integer ms);
        begin
            $display("{\"event\":\"%0s\",\"guard_passed\":%0s,\"action_passed\":%0s,\"measured_ms\":%0d}",
                     event_name, "true", "true", ms);
        end
    endtask

    initial begin
        #10;
        #(LOAD_DELAY);
        elapsed = LOAD_DELAY;
        emit_fact("load", elapsed);
        $finish;
    end
endmodule
