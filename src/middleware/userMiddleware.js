const jwt = require("jsonwebtoken");
const User = require("../models/users");
const redisClient = require("../config/redis");
// middleware to verify token

const userMiddleware = async(req, res, next) => {
    try{
        const token = req.cookies.token;    
        if(!token){
            return res.status(401).json({ message: "Unauthorized" });
        }

        const payload = jwt.verify(token, process.env.JWT_SECRET_KEY);
        
        const { _id} = payload;

        if(!_id){
            return res.status(401).json({ message: "Unauthorized" });
        }

        const result = await User.findById(_id);
        if(!result){
            return res.status(401).json({ message: "Unauthorized" });
        }

        // now check token is present in redis blocklist or not

        const IsBlocked = await redisClient.exists(`token:${token}`);
        if(IsBlocked){
            return res.status(401).json({ message: "Unauthorized" });
        }
        req.user = result; // attach user data to request object
        next(); 
    }

    catch(err){
        res.status(500).json({ message: "Internal Server Error : "+ err.message });
    }
};

module.exports = userMiddleware;