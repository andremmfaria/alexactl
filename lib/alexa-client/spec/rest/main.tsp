import "@typespec/http";
import "@typespec/openapi";
import "@typespec/openapi3";
import "./modeled/devices.tsp";
import "./modeled/behaviors.tsp";
import "./modeled/routines.tsp";
import "./modeled/phoenix.tsp";
import "./modeled/np.tsp";
import "./modeled/account.tsp";
import "./catalog.generated.tsp";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

// Entry point of the REST spec (plan P-001 D2). Two tiers share this service: the hand written
// modeled tier (modeled/*.tsp) and the generated catalog tier (catalog.generated.tsp).
@service(#{ title: "Alexa app REST (alexa-client spec)" })
@info(#{ version: "0.0.0" })
@server("https://alexa.amazon.com", "Default marketplace host; the real host depends on the account")
namespace AlexaClient;
