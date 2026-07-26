const cookieParser = require("cookie-parser");
const express = require("express");
const app = express();
require("dotenv").config();
const main = require("./config/db");
const authRouter = require("./routes/userAuth");
const redisClient = require("./config/redis");
const problemRouter = require("./routes/problemCreator");
const submitRouter = require("./routes/submit");
const contestRouter = require("./routes/contestRouter");
const hackathonRouter = require("./routes/hackathonRouter")
const aiRouter = require("./routes/aiChattingRouter");
const cors = require('cors');



app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));
app.use(cookieParser());

app.use(cors({
    origin : 'http://localhost:5173',
    credentials :true
}))

// routes
app.use("/user", authRouter);
app.use("/problem", problemRouter);
app.use("/submission",submitRouter);
app.use("/contest", contestRouter);
app.use("/hackathon",hackathonRouter);
app.use("/ai", aiRouter);

const InitializeConnection = async () => {
    try {
        await Promise.all([main(), redisClient.connect()]);      
        console.log("Connected to the database successfully!");
        app.listen(process.env.PORT, () => {
            console.log("Server is running on port : " +process.env.PORT);
        }); 

    } catch (err) {
        console.error("Failed to connect to the database:", err);
    }
};

InitializeConnection();






