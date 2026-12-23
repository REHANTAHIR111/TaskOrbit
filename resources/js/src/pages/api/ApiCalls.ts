import { Api } from "./Api";

const actionFeedback = (url: string, data: any, payload?: any) => {
    if (!data?.success || /preview/i.test(url)) return;
    if (/delete|restore|remove|trash/i.test(url) || payload?.archive || payload?.restore) {
        window.dispatchEvent(new CustomEvent('taskorbit:action-feedback', { detail: { restore: /restore/i.test(url) || payload?.restore } }));
    }
};

const csrfToken = () => document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';

const get = async (url: any) => {
  var data;
  let header = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-CSRF-TOKEN': csrfToken(),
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
      actionFeedback(String(url), responseJson);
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
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrfToken() },
            body: JSON.stringify(formdata),
        });
        const data = await response.json();
        actionFeedback(url, data, formdata);
        return data as T;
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
    headers: header,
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
    headers: header,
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
