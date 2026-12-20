package com.mantify.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Starts Mantify's engine on the phone (Engine + EngineServer) and tells the app's page where to
 * reach it: start() -> { port, key }. See src/lib/phoneApi.js.
 */
@CapacitorPlugin(name = "MantifyEngine")
public class EnginePlugin extends Plugin {

    @Override
    public void load() {
        // Start early, so the programs are ready by the time the first song is played.
        Engine engine = Engine.get(getContext());
        engine.background.execute(() -> {
            try {
                engine.server();
            } catch (Exception ignored) {
                // start() reports it.
            }
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        Engine engine = Engine.get(getContext());
        engine.background.execute(() -> {
            try {
                EngineServer server = engine.server();
                JSObject r = new JSObject();
                r.put("port", server.port());
                r.put("key", server.key());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Mantify's engine did not start (" + e.getMessage() + ").");
            }
        });
    }
}
