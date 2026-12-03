import { Api } from "./Api";


const authHeaders = () => ({\n  Accept: 'application/json',\n  'Content-Type': 'application/json',\n  ...(localStorage.getItem('auth_token') ? { Authorization: `Bearer ${localStorage.getItem('auth_token')}` } : {}),\n});\n\nconst get = async (url: any) => {
  var data;
  let header = {
    ...authHeaders(),
  };
  //console.log('test data',Api + 'dashboard')
  await fetch(Api + url, {
    method: 'GET',
    headers: header,
    //Request Type
  })
    .then((response) => response.json())
    .then((responseJson) => {
      //console.log(responseJson)
      data = responseJson;
    })
    .catch((error) => console.error(error));
  return data
}

const getImage = async (url: any) => {
  var data;
  
  let header = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  //console.log('test data',Api + 'dashboard')
  await fetch(url, {
    method: 'GET',
    headers: header,
    //Request Type
  })
    .then((response) => response.json())
    .then((responseJson) => {
      //console.log(responseJson)
      data = responseJson;
    })
    .catch((error) => console.error(error));
  return data
}

const post = async <T = any>(url: string, formdata: unknown): Promise<T | undefined> => {
    try {
        const response = await fetch(Api + url, {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify(formdata),
        });
        return await response.json() as T;
    } catch (error) {
        console.error(error);
    }
};

const fetchData = async (url: any, formdata: any) => {
  var data;
  let header = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  await fetch(Api + url, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(formdata)
  })
    .then((response) => response.blob())
    .then((responseJson) => {
      data = responseJson
    })
    .catch((error) => console.error(error));
  return data
}


const postimage = async (url: any, formdata: any) => {
  var data;
  let header = {
    // Accept: 'application/json',
    'Content-Type': 'multipart/form-data',
  };
  await fetch(Api + url, {
    method: 'POST',
    headers: { ...(localStorage.getItem('auth_token') ? { Authorization: `Bearer ${localStorage.getItem('auth_token')}` } : {}) },
    body: formdata,
  })
    .then((response) => response.json())
    .then((responseJson) => {
      data = responseJson
    })
    .catch((error) => console.error(error));
  return data
}
export { get, post, postimage, fetchData ,getImage}
