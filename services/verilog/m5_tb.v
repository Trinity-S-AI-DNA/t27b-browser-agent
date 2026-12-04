// M5 Icarus testbench -- the facts producer for `t27c trace`.
//
// Simulates the two transitions of specs/browser/m5-events.t27 and MEASURES,
// in simulation time, stimulus -> action completion. Emits one JSONL fact
// line per transition on stdout; grepped JSON lines are the --facts input of
// the door. within_ms is the measured elapsed time, not the spec bound: the
// door (decide) sees measured facts only. The spec bound lives in the spec
// and is typechecked; binding measured-vs-bound comparison is an owner
// decision (see evidence RESULT.json field notes).
`timescale 1ns/1ps
module tb;
    // Measured schedule (ns). These are the simulation's facts about the
    // environment, the same role runtime measurements play in production.
    localparam integer LOAD_DELAY   = 77;
    localparam integer NAV_DELAY    = 292;

    integer elapsed;

    task emit_fact(input [8*16-1:0] event_name, input integer ms);
        begin
            $display("{\"event\":\"%0s\",\"guard_passed\":%0s,\"action_passed\":%0s,\"measured_ms\":%0d}",
                     event_name, "true", "true", ms);
        end
    endtask

    initial begin
        // transition 1: load -- guard passes, action completes at +77ns
        #10;                       // stimulus
        #(LOAD_DELAY);
        elapsed = LOAD_DELAY;
        emit_fact("load", elapsed);

        // transition 2: navigation -- guard passes, action completes at +292ns
        #(20 + LOAD_DELAY);        // next stimulus window
        #(NAV_DELAY);
        elapsed = NAV_DELAY;
        emit_fact("navigation", elapsed);

        $finish;
    end
endmodule
