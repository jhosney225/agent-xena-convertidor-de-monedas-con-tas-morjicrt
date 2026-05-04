
```javascript
const Anthropic = require("@anthropic-ai/sdk");
const https = require("https");

const client = new Anthropic();

// Tool definitions for currency conversion
const tools = [
  {
    name: "get_exchange_rates",
    description:
      "Get current exchange rates for a specific currency against multiple other currencies",
    input_schema: {
      type: "object",
      properties: {
        base_currency: {
          type: "string",
          description:
            "The base currency code (e.g., USD, EUR, GBP). Default is USD",
        },
        target_currencies: {
          type: "array",
          items: {
            type: "string",
          },
          description:
            "Array of target currency codes to get rates for (e.g., [EUR, MXN, JPY])",
        },
      },
      required: ["base_currency", "target_currencies"],
    },
  },
  {
    name: "convert_currency",
    description:
      "Convert an amount from one currency to another using current exchange rates",
    input_schema: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          description: "The amount to convert",
        },
        from_currency: {
          type: "string",
          description: "The source currency code (e.g., USD)",
        },
        to_currency: {
          type: "string",
          description: "The target currency code (e.g., EUR)",
        },
      },
      required: ["amount", "from_currency", "to_currency"],
    },
  },
];

// Function to fetch exchange rates from an API
function fetchExchangeRates(baseCurrency, targetCurrencies) {
  return new Promise((resolve, reject) => {
    // Using exchangerate-api.com free tier
    const url = `https://api.exchangerate-api.com/v4/latest/${baseCurrency}`;

    https
      .get(url, (res) => {
        let data = "";

        res.on("data", (chunk) => {
          data += chunk;
        });

        res.on("end", () => {
          try {
            const jsonData = JSON.parse(data);
            const rates = {};

            if (jsonData.rates) {
              for (const currency of targetCurrencies) {
                if (jsonData.rates[currency]) {
                  rates[currency] = jsonData.rates[currency];
                }
              }
            }

            resolve({
              base: baseCurrency,
              rates: rates,
              timestamp: new Date().toISOString(),
            });
          } catch (error) {
            reject(new Error("Failed to parse exchange rates: " + error));
          }
        });
      })
      .on("error", (error) => {
        reject(new Error("Failed to fetch exchange rates: " + error));
      });
  });
}

// Tool implementation functions
async function handleGetExchangeRates(baseCurrency, targetCurrencies) {
  try {
    const result = await fetchExchangeRates(baseCurrency, targetCurrencies);
    return {
      success: true,
      data: result,
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
    };
  }
}

async function handleConvertCurrency(amount, fromCurrency, toCurrency) {
  try {
    const result = await fetchExchangeRates(fromCurrency, [toCurrency]);

    if (result.rates && result.rates[toCurrency]) {
      const convertedAmount = amount * result.rates[toCurrency];
      return {
        success: true,
        data: {
          original_amount: amount,
          from_currency: fromCurrency,
          to_currency: toCurrency,
          converted_amount: convertedAmount,
          exchange_rate: result.rates[toCurrency],
          timestamp: result.timestamp,
        },
      };
    } else {
      return {
        success: false,
        error: `Could not get exchange rate for ${toCurrency}`,
      };
    }
  } catch (error) {
    return {
      success: false,
      error: error.message,
    };
  }
}

// Process tool calls from Claude
async function processToolCall(toolName, toolInput) {
  console.log(`\n🔧 Processing tool: ${toolName}`);
  console.log(`   Input: ${JSON.stringify(toolInput)}`);

  if (toolName === "get_exchange_rates") {
    return await handleGetExchangeRates(
      toolInput.base_currency,
      toolInput.target_currencies
    );
  } else if (toolName === "convert_currency") {
    return await handleConvertCurrency(
      toolInput.amount,
      toolInput.from_currency,
      toolInput.to_currency
    );
  }

  return { success: false, error: `Unknown tool: ${toolName}` };
}

// Main conversation loop with Claude
async function runCurrencyConverter(userQuery) {
  console.log(`\n📝 User Query: ${userQuery}`);
  console.log("=".repeat(60));

  const messages = [
    {
      role: "user",
      content: userQuery,
    },
  ];

  let response = await client.messages.create({
    model: "claude-3-5-sonnet-20241022",
    max_tokens: 1024,
    tools: tools,
    messages: messages,
  });

  console.log(`\n🤖 Claude Response (initial):`);
  console.log(`   Stop Reason: ${response.stop_reason}`);

  // Keep processing until Claude stops using tools
  while (response.stop_reason === "tool_use") {
    const toolUseBlocks = response.content.filter(
      (block) => block.type === "tool_use"
    );

    // Process each tool use
    const toolResults = [];

    for (const toolUse of