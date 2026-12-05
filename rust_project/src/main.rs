// Test module for generated Rust code from .t27 specs
mod click {
    include!("click.rs");
}

fn main() {
    // Test on_click
    assert!(click::on_click(true, true, true) == true, "on_click all true should pass");
    assert!(click::on_click(false, true, true) == false, "on_click url not allowed should fail");
    assert!(click::on_click(true, false, true) == false, "on_click place not matched should fail");
    assert!(click::on_click(true, true, false) == false, "on_click clicks within limit should fail");
    
    // Test click_count_ok
    assert!(click::click_count_ok(0) == true, "click_count_ok(0) should pass");
    assert!(click::click_count_ok(3) == true, "click_count_ok(MAX_CLICKS) should pass");
    assert!(click::click_count_ok(4) == false, "click_count_ok(MAX_CLICKS+1) should fail");
    
    // Test click_timeout_ok
    assert!(click::click_timeout_ok(0) == true, "click_timeout_ok(0) should pass");
    assert!(click::click_timeout_ok(30000) == true, "click_timeout_ok(CLICK_TIMEOUT_MS) should pass");
    assert!(click::click_timeout_ok(30001) == false, "click_timeout_ok(CLICK_TIMEOUT_MS+1) should fail");
    
    // Test navigation_timeout_ok
    assert!(click::navigation_timeout_ok(0) == true, "navigation_timeout_ok(0) should pass");
    assert!(click::navigation_timeout_ok(30000) == true, "navigation_timeout_ok(NAVIGATION_TIMEOUT_MS) should pass");
    assert!(click::navigation_timeout_ok(30001) == false, "navigation_timeout_ok(NAVIGATION_TIMEOUT_MS+1) should fail");
    
    println!("All tests passed!");
}
