const validator = require("validator");
const validate = (data)=>{

    const MandatoryFields = ["firstName", "emailId", "password"];

    const IsAllowed =MandatoryFields.every((k) => Object.keys(data).includes(k));

    if(!IsAllowed){
        throw new Error("Missing mandatory fields");
    }

    if(!validator.isEmail(data.emailId)){
        throw new Error("Invalid email id");
    }

    if(!validator.isStrongPassword(data.password)){
        throw new Error("Password should be strong");
    }


}

module.exports = validate;